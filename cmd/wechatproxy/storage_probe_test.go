package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const probeTestFile = "cloud://test-env.test-bucket/sample (1).mp4"
const probeTestDownloadURL = "https://test-bucket.tcb.qcloud.la/sample (1).mp4?sign=provider%2Bopaque%3D&t=123"

func TestStorageProbeAuthorizationAndCredentialIsolation(t *testing.T) {
	for _, tc := range []struct {
		name, cookie, identity string
		authStatus, want       int
	}{
		{"anonymous", "", "", 200, 401},
		{"expired", "expired", "", 401, 401},
		{"forbidden", "forbidden", "", 403, 403},
		{"staff", "staff", `{"user":{"id":2,"root":false}}`, 200, 403},
		{"missing-user", "broken", `{}`, 200, 403},
		{"invalid-identity", "broken", `not json`, 200, 503},
		{"admin", "admin", `{"user":{"id":1,"root":true}}`, 200, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cloudCalls := 0
			auth := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/api/me" || r.Header.Get("Cookie") != "anyi_session="+tc.cookie {
					t.Error("unexpected identity request")
				}
				if r.Header.Get("Origin") != "https://example.test" || r.Header.Get("Sec-Fetch-Site") != "same-origin" {
					t.Error("lost origin context")
				}
				if r.Header.Get("X-WX-OPENID") != "" || r.Header.Get("Authorization") != "" {
					t.Error("unrelated credentials forwarded")
				}
				w.WriteHeader(tc.authStatus)
				_, _ = w.Write([]byte(tc.identity))
			}))
			defer auth.Close()
			cloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				cloudCalls++
				if r.Header.Get("Cookie") != "" || r.Header.Get("Authorization") != "" || r.Header.Get("X-WX-OPENID") != "" {
					t.Error("user credentials reached storage API")
				}
				var input struct {
					Env   string `json:"env"`
					Files []struct {
						ID  string `json:"fileid"`
						Age int    `json:"max_age"`
					} `json:"file_list"`
				}
				if err := json.NewDecoder(r.Body).Decode(&input); err != nil || r.Method != "POST" || input.Env != "test-env" || len(input.Files) != 1 || input.Files[0].ID != probeTestFile || input.Files[0].Age != 60 {
					t.Error("unexpected storage request")
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"errcode": 0, "file_list": []any{map[string]any{"fileid": probeTestFile, "status": 0, "download_url": probeTestDownloadURL}}})
			}))
			defer cloud.Close()
			p := storageProbe{upstream: auth.URL, env: "test-env", fileID: probeTestFile, authClient: auth.Client(), cloudClient: cloud.Client(), cloudEndpoint: cloud.URL, active: make(chan struct{}, 1)}
			r := httptest.NewRequest("POST", storageProbePath, strings.NewReader(`{}`))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("Origin", "https://example.test")
			r.Header.Set("Sec-Fetch-Site", "same-origin")
			r.Header.Set("X-WX-OPENID", "untrusted")
			r.Header.Set("Authorization", "unrelated")
			r.AddCookie(&http.Cookie{Name: "other_session", Value: "must-not-forward"})
			if tc.cookie != "" {
				r.AddCookie(&http.Cookie{Name: "anyi_session", Value: tc.cookie})
			}
			w := httptest.NewRecorder()
			p.wrap(http.NotFoundHandler()).ServeHTTP(w, r)
			if w.Code != tc.want {
				t.Fatalf("got %d, want %d", w.Code, tc.want)
			}
			if tc.want != 200 && cloudCalls != 0 {
				t.Fatal("unauthorized storage request occurred")
			}
			if tc.want == 200 {
				var result struct {
					URL     string `json:"url"`
					Expires int64  `json:"expires"`
				}
				if json.Unmarshal(w.Body.Bytes(), &result) != nil || result.URL != probeTestDownloadURL || result.Expires < time.Now().Unix()+55 || cloudCalls != 1 {
					t.Fatal("invalid playback response")
				}
			}
			if w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("playback response can be cached")
			}
		})
	}
}

func TestStorageProbeRejectsCallerSelectedFiles(t *testing.T) {
	p := storageProbe{}
	for _, body := range []string{`{"fileid":"another"}`, `{"env":"another"}`, `{"max_age":9999}`, `null`, `[]`, `{} {}`, strings.Repeat(" ", 1025)} {
		r := httptest.NewRequest("POST", storageProbePath, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		p.wrap(http.NotFoundHandler()).ServeHTTP(w, r)
		if w.Code != 400 {
			t.Errorf("input %q returned %d", body, w.Code)
		}
	}
}

func TestStorageProbeRejectsUnexpectedStorageResponse(t *testing.T) {
	auth := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{"user":{"id":1,"root":true}}`)) }))
	defer auth.Close()
	for _, tc := range []struct {
		name, id, link string
		code, status   int
	}{
		{"wrong-file", "cloud://test-env.test-bucket/another.mp4", "https://test-bucket.tcb.qcloud.la/sample.mp4", 0, 0},
		{"file-error", probeTestFile, "https://test-bucket.tcb.qcloud.la/sample.mp4", 0, -1},
		{"cloud-error", probeTestFile, "https://test-bucket.tcb.qcloud.la/sample.mp4", 48001, 0},
		{"insecure-url", probeTestFile, "http://test-bucket.tcb.qcloud.la/sample.mp4", 0, 0},
		{"foreign-url", probeTestFile, "https://example.test/sample.mp4", 0, 0},
		{"deceptive-host", probeTestFile, "https://test-bucket.tcb.qcloud.la.example.test/sample.mp4", 0, 0},
		{"url-credentials", probeTestFile, "https://user:password@test-bucket.tcb.qcloud.la/sample.mp4", 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cloud := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_ = json.NewEncoder(w).Encode(map[string]any{"errcode": tc.code, "file_list": []any{map[string]any{"fileid": tc.id, "download_url": tc.link, "status": tc.status}}})
			}))
			defer cloud.Close()
			p := storageProbe{upstream: auth.URL, env: "test-env", fileID: probeTestFile, authClient: auth.Client(), cloudClient: cloud.Client(), cloudEndpoint: cloud.URL, active: make(chan struct{}, 1)}
			r := httptest.NewRequest("POST", storageProbePath, strings.NewReader(`{}`))
			r.Header.Set("Content-Type", "application/json")
			r.AddCookie(&http.Cookie{Name: "anyi_session", Value: "admin"})
			w := httptest.NewRecorder()
			p.wrap(http.NotFoundHandler()).ServeHTTP(w, r)
			if w.Code != 502 || strings.Contains(w.Body.String(), tc.link) {
				t.Fatal("unexpected storage result was exposed")
			}
		})
	}
}

func TestStorageProbeConfigurationAndRedirects(t *testing.T) {
	t.Setenv("STORAGE_PROBE_ENV", "")
	t.Setenv("STORAGE_PROBE_FILE_ID", "")
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	h, err := storageProbeFromEnv(next)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("POST", storageProbePath, nil))
	if w.Code != 204 {
		t.Fatal("disabled probe intercepted request")
	}
	t.Setenv("STORAGE_PROBE_ENV", "test-env")
	t.Setenv("STORAGE_PROBE_FILE_ID", "cloud://another-env.bucket/sample.mp4")
	if _, err = storageProbeFromEnv(next); err == nil {
		t.Fatal("accepted file from another environment")
	}
	t.Setenv("STORAGE_PROBE_FILE_ID", probeTestFile)
	t.Setenv("UPSTREAM_URL", "https://example.test")
	if _, err = storageProbeFromEnv(next); err != nil {
		t.Fatal(err)
	}
	redirected := false
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { redirected = true }))
	defer target.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, target.URL, 302) }))
	defer source.Close()
	client := &http.Client{CheckRedirect: noRedirect}
	response, err := client.Get(source.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if redirected || response.StatusCode != 302 {
		t.Fatal("followed a credential-bearing redirect")
	}
}
