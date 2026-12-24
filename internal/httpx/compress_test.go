package httpx

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCompressJSON(t *testing.T) {
	h := CompressJSON(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/file" {
			w.Header().Set("Content-Type", "application/zip")
			io.WriteString(w, "file")
			return
		}
		WriteJSON(w, http.StatusCreated, "hi")
	}))
	for _, c := range []struct{ path, accept, encoding, body string }{
		{"/api/x", "gzip, br", "gzip", "\"hi\"\n"},
		{"/api/x", "", "", "\"hi\"\n"},
		{"/api/file", "gzip", "", "file"},
		{"/x", "gzip", "", "\"hi\"\n"},
	} {
		r := httptest.NewRequest("GET", c.path, nil)
		r.Header.Set("Accept-Encoding", c.accept)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		var body io.Reader = w.Body
		if got := w.Header().Get("Content-Encoding"); got != c.encoding {
			t.Errorf("%+v: encoding %q", c, got)
		} else if got == "gzip" {
			body, _ = gzip.NewReader(w.Body)
		}
		if got, err := io.ReadAll(body); err != nil || string(got) != c.body {
			t.Errorf("%+v: %q, %v", c, got, err)
		}
		if want := c.path != "/api/file"; want != (w.Code == http.StatusCreated) {
			t.Errorf("%+v: status %d", c, w.Code)
		}
	}
}
