package httpx

import (
	"compress/gzip"
	"net/http"
	"strings"
	"sync"
)

var gzips = sync.Pool{New: func() any { return gzip.NewWriter(nil) }}

// CompressJSON gzips the API's JSON for clients that accept it: everything of
// one landlord's, sent on each load and after each change, is over ten times
// smaller. The web app's own files are compressed in front of the server.
func CompressJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Add("Vary", "Accept-Encoding")
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			next.ServeHTTP(w, r)
			return
		}
		c := &compressor{ResponseWriter: w}
		next.ServeHTTP(c, r)
		if c.gz != nil {
			c.gz.Close()
			gzips.Put(c.gz)
		}
	})
}

type compressor struct {
	http.ResponseWriter
	gz      *gzip.Writer // once JSON is being written
	started bool
}

func (c *compressor) WriteHeader(code int) {
	if h := c.Header(); !c.started && h.Get("Content-Type") == "application/json" {
		h.Set("Content-Encoding", "gzip")
		h.Del("Content-Length")
		c.gz = gzips.Get().(*gzip.Writer)
		c.gz.Reset(c.ResponseWriter)
	}
	c.started = true
	c.ResponseWriter.WriteHeader(code)
}

func (c *compressor) Write(b []byte) (int, error) {
	if !c.started {
		c.WriteHeader(http.StatusOK)
	}
	if c.gz != nil {
		return c.gz.Write(b)
	}
	return c.ResponseWriter.Write(b)
}

// Unwrap lets handlers use http.ResponseController, e.g. to extend a deadline.
func (c *compressor) Unwrap() http.ResponseWriter { return c.ResponseWriter }
