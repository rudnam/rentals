package config

import (
	"log/slog"
	"strings"
	"testing"
)

func env(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestDefaults(t *testing.T) {
	c, err := Load(env(map[string]string{}))
	if err != nil {
		t.Fatal(err)
	}
	if c.Addr != ":8080" || !c.SecureCookies || c.TrustProxy || !c.AllowSignup ||
		c.AuthRateLimit != 10 || c.LogLevel != slog.LevelInfo || c.AndroidAPK != "" ||
		c.DatabasePath != "/data/app.db" {
		t.Errorf("defaults = %+v", c)
	}
}

func TestParsesValues(t *testing.T) {
	c, err := Load(env(map[string]string{
		"COOKIE_SECURE":             "false",
		"PUBLIC_ORIGIN":             "https://app.example.com/",
		"LOG_LEVEL":                 "debug",
		"AUTH_RATE_LIMIT":           "1000",
		"ANDROID_PACKAGE":           "com.example.app",
		"ANDROID_CERT_FINGERPRINTS": " AA:BB , CC:DD,",
		"ANDROID_APK":               "/downloads/app.apk",
	}))
	if err != nil {
		t.Fatal(err)
	}
	if c.SecureCookies || c.PublicOrigin != "https://app.example.com" || c.LogLevel != slog.LevelDebug ||
		c.AuthRateLimit != 1000 || len(c.AndroidCertFingerprints) != 2 || c.AndroidCertFingerprints[1] != "CC:DD" ||
		c.AndroidAPK != "/downloads/app.apk" {
		t.Errorf("parsed = %+v", c)
	}
}

func TestReportsEveryError(t *testing.T) {
	_, err := Load(env(map[string]string{
		"COOKIE_SECURE":    "maybe",
		"AUTH_RATE_LIMIT":  "0",
		"LOG_LEVEL":        "loud",
		"ANDROID_PACKAGE":  "com.example.app",
		"GOOGLE_CLIENT_ID": "id.apps.googleusercontent.com",
		"SMTP_HOST":        "smtp.example.com",
	}))
	if err == nil {
		t.Fatal("no error")
	}
	for _, want := range []string{"COOKIE_SECURE", "AUTH_RATE_LIMIT", "LOG_LEVEL", "ANDROID_CERT_FINGERPRINTS", "GOOGLE_CLIENT_SECRET", "PUBLIC_ORIGIN", "MAIL_FROM"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error does not mention %s: %v", want, err)
		}
	}
}

func TestDemoFollowsSignup(t *testing.T) {
	for _, c := range []struct {
		env  map[string]string
		want bool
	}{
		{map[string]string{}, true},
		{map[string]string{"ALLOW_SIGNUP": "false"}, false},
		{map[string]string{"ALLOW_SIGNUP": "false", "DEMO": "true"}, true},
		{map[string]string{"DEMO": "false"}, false},
	} {
		got, err := Load(env(c.env))
		if err != nil {
			t.Fatal(err)
		}
		if got.Demo != c.want {
			t.Errorf("%v: Demo = %v, want %v", c.env, got.Demo, c.want)
		}
	}
}
