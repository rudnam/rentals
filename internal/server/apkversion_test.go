package server

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"
)

// binaryManifest compiles a minimal AndroidManifest.xml, <manifest
// package=… android:versionCode=code android:versionName=name>, to Android's
// binary XML, laid out as aapt2 does: the string pool, the resource map
// naming the android: attributes, a namespace, then the element.
func binaryManifest(code uint32, name string, utf8Pool bool) []byte {
	le := binary.LittleEndian
	strs := []string{"versionCode", "versionName", "package", "android",
		"http://schemas.android.com/apk/res/android", "manifest", "com.example.app", name}
	const (
		sVersionCode, sVersionName, sPackage, sPrefix, sURI, sManifest, sPkgValue, sNameValue = 0, 1, 2, 3, 4, 5, 6, 7
	)

	// String pool.
	var data []byte
	offsets := make([]byte, 4*len(strs))
	for i, s := range strs {
		le.PutUint32(offsets[4*i:], uint32(len(data)))
		if utf8Pool {
			data = append(data, byte(len(utf16.Encode([]rune(s)))), byte(len(s)))
			data = append(data, s...)
			data = append(data, 0)
		} else {
			u := utf16.Encode([]rune(s))
			data = le.AppendUint16(data, uint16(len(u)))
			for _, c := range u {
				data = le.AppendUint16(data, c)
			}
			data = le.AppendUint16(data, 0)
		}
	}
	for len(data)%4 != 0 {
		data = append(data, 0)
	}
	var flags uint32
	if utf8Pool {
		flags = utf8Flag
	}
	pool := chunk(resStringPoolType, 28, func(b []byte) []byte {
		b = le.AppendUint32(b, uint32(len(strs)))
		b = le.AppendUint32(b, 0) // styles
		b = le.AppendUint32(b, flags)
		b = le.AppendUint32(b, uint32(28+len(offsets)))
		b = le.AppendUint32(b, 0)
		return append(append(b, offsets...), data...)
	})

	resMap := chunk(resXMLResourceMap, 8, func(b []byte) []byte {
		b = le.AppendUint32(b, attrVersionCode)
		return le.AppendUint32(b, attrVersionName)
	})

	node := func(b []byte) []byte {
		b = le.AppendUint32(b, 1)             // line
		return le.AppendUint32(b, 0xffffffff) // no comment
	}
	namespace := chunk(0x0100, 16, func(b []byte) []byte {
		b = node(b)
		b = le.AppendUint32(b, sPrefix)
		return le.AppendUint32(b, sURI)
	})

	attr := func(b []byte, ns, name, raw uint32, typ byte, value uint32) []byte {
		b = le.AppendUint32(b, ns)
		b = le.AppendUint32(b, name)
		b = le.AppendUint32(b, raw)
		b = le.AppendUint16(b, 8)
		b = append(b, 0, typ)
		return le.AppendUint32(b, value)
	}
	none := uint32(0xffffffff)
	element := chunk(resXMLStartElem, 16, func(b []byte) []byte {
		b = node(b)
		b = le.AppendUint32(b, none)
		b = le.AppendUint32(b, sManifest)
		b = le.AppendUint16(b, 20) // attributeStart
		b = le.AppendUint16(b, 20) // attributeSize
		b = le.AppendUint16(b, 3)  // attributeCount
		b = append(b, 0, 0, 0, 0, 0, 0)
		b = attr(b, sURI, sVersionCode, none, typeIntDec, code)
		b = attr(b, sURI, sVersionName, sNameValue, typeString, sNameValue)
		return attr(b, none, sPackage, sPkgValue, typeString, sPkgValue)
	})

	body := append(append(append(pool, resMap...), namespace...), element...)
	return chunk(resXMLType, 8, func(b []byte) []byte { return append(b, body...) })
}

// chunk is a ResChunk_header of typ with a header headerSize long, followed
// by what fill appends (the rest of the header, then the body).
func chunk(typ uint16, headerSize uint16, fill func([]byte) []byte) []byte {
	b := fill(make([]byte, 8))
	binary.LittleEndian.PutUint16(b, typ)
	binary.LittleEndian.PutUint16(b[2:], headerSize)
	binary.LittleEndian.PutUint32(b[4:], uint32(len(b)))
	return b
}

// writeAPK writes a zip with the manifest and, unless empty, a changelog.
func writeAPK(t *testing.T, file string, manifest []byte, changelogJSON string) {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name string, data []byte) {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	add("AndroidManifest.xml", manifest)
	if changelogJSON != "" {
		add("assets/changelog.json", []byte(changelogJSON))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestParseManifestVersion(t *testing.T) {
	for _, utf8Pool := range []bool{false, true} {
		v, err := parseManifestVersion(binaryManifest(42, "1.2.42", utf8Pool))
		if err != nil || v.Code != 42 || v.Name != "1.2.42" {
			t.Errorf("utf8=%v: %+v, %v", utf8Pool, v, err)
		}
	}
	if _, err := parseManifestVersion([]byte("<manifest/>")); err == nil {
		t.Error("text XML parsed")
	}
	full := binaryManifest(42, "1.2.42", false)
	for n := 0; n < len(full); n += 7 {
		parseManifestVersion(full[:n]) // cut short: an error, never a panic
	}
}

func TestDownloadsHandler(t *testing.T) {
	file := filepath.Join(t.TempDir(), "rentals.apk")
	h := downloads(file)
	call := func(target string) string {
		t.Helper()
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status %d: %s", target, rec.Code, rec.Body.String())
		}
		return rec.Body.String()
	}

	if body := call("/api/downloads"); body != `{"android":null}`+"\n" {
		t.Errorf("before the APK exists: %s", body)
	}

	// Not a real APK: offered, but with no version.
	if err := os.WriteFile(file, []byte("PK fake apk"), 0o644); err != nil {
		t.Fatal(err)
	}
	if body := call("/api/downloads"); !strings.Contains(body, `"url":"/download/rentals.apk"`) ||
		!strings.Contains(body, `"size":11`) || strings.Contains(body, "version") {
		t.Errorf("fake APK: %s", body)
	}

	// A real build: its version, read again because the file changed.
	writeAPK(t, file, binaryManifest(4, "2.1", false), "")
	if body := call("/api/downloads"); strings.Contains(body, `"changelog"`) ||
		!strings.Contains(body, `"version":4,"version_name":"2.1"`) {
		t.Fatalf("without changelog: %s", body)
	}

	// With assets/changelog.json, ?since= keeps the newer entries.
	writeAPK(t, file, binaryManifest(4, "2.1", false), `[
		{"version":4,"version_name":"2.1","en":["Show what's new"],"ja":["変更内容を表示"]},
		{"version":3,"version_name":"2.0.3","en":["Faster start"]},
		{"version":2,"version_name":"2.0.2","en":["Older fix"]}
	]`)
	type resp struct {
		Android struct {
			Version   int64            `json:"version"`
			Changelog []changelogEntry `json:"changelog"`
		} `json:"android"`
	}
	var all, since2 resp
	if err := json.Unmarshal([]byte(call("/api/downloads")), &all); err != nil || len(all.Android.Changelog) != 3 {
		t.Fatalf("all entries: err=%v len=%d", err, len(all.Android.Changelog))
	}
	if err := json.Unmarshal([]byte(call("/api/downloads?since=2")), &since2); err != nil ||
		len(since2.Android.Changelog) != 2 || since2.Android.Changelog[0].Version != 4 ||
		since2.Android.Changelog[1].Version != 3 || since2.Android.Changelog[0].Ja[0] != "変更内容を表示" {
		t.Fatalf("since=2 entries: %+v (err=%v)", since2.Android.Changelog, err)
	}
	if body := call("/api/downloads?since=4"); strings.Contains(body, `"changelog"`) || !strings.Contains(body, `"version":4`) {
		t.Fatalf("since=4 should omit changelog: %s", body)
	}

	// A malformed changelog doesn't hide the version.
	writeAPK(t, file, binaryManifest(5, "2.2", true), `{not json`)
	var broken resp
	if err := json.Unmarshal([]byte(call("/api/downloads")), &broken); err != nil ||
		broken.Android.Version != 5 || len(broken.Android.Changelog) != 0 {
		t.Fatalf("malformed changelog: %+v (err=%v)", broken, err)
	}
}
