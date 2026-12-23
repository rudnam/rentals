package server_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rudnam/rentals/internal/config"
)

// The APK download, through the whole server. The version and changelog
// are tested in apkversion_test.go.
func TestAndroidDownload(t *testing.T) {
	// Without ANDROID_APK: nothing offered.
	ts := newTestServer(t)
	if _, body := get(t, ts.URL+"/api/downloads"); body != `{"android":null}`+"\n" {
		t.Errorf("downloads without an APK: %s", body)
	}
	if resp, _ := get(t, ts.URL+"/download/rentals.apk"); resp.StatusCode != 404 {
		t.Errorf("APK without one: %d", resp.StatusCode)
	}

	// Set, but not published yet.
	file := filepath.Join(t.TempDir(), "rentals.apk")
	ts = newTestServer(t, func(c *config.Config) { c.AndroidAPK = file })
	if _, body := get(t, ts.URL+"/api/downloads"); body != `{"android":null}`+"\n" {
		t.Errorf("downloads before the APK exists: %s", body)
	}
	if resp, _ := get(t, ts.URL+"/download/rentals.apk"); resp.StatusCode != 404 {
		t.Errorf("APK before it exists: %d", resp.StatusCode)
	}

	// Dropped in while the server runs.
	if err := os.WriteFile(file, []byte("PK fake apk"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, body := get(t, ts.URL+"/api/downloads"); !strings.Contains(body, `"url":"/download/rentals.apk"`) {
		t.Errorf("downloads: %s", body)
	}
	resp, body := get(t, ts.URL+"/download/rentals.apk")
	if resp.StatusCode != 200 || body != "PK fake apk" ||
		resp.Header.Get("Content-Type") != "application/vnd.android.package-archive" ||
		!strings.Contains(resp.Header.Get("Content-Disposition"), "rentals.apk") ||
		resp.Header.Get("Cache-Control") != "no-cache" {
		t.Errorf("APK: %d %q %v", resp.StatusCode, body, resp.Header)
	}
}
