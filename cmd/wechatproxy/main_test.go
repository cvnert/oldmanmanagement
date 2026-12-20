package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBridgeForwardsAuthenticationAndPreservesOrigin(t *testing.T) {
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Cookie") != "anyi_session=test-session" || r.Header.Get("X-Community") != "7" {
			t.Error("authentication or community context was lost")
		}
		if r.Header.Get("Origin") != "https://untrusted.example" || r.Header.Get("Sec-Fetch-Site") != "cross-site" {
			t.Error("upstream CSRF context was changed")
		}
		if r.Header.Get("X-WX-OPENID") != "" || r.Header.Get("X-Forwarded-Host") != "" {
			t.Error("unexpected cloud or forwarding headers reached upstream")
		}
		body, _ := io.ReadAll(r.Body)
		if string(body) != `{"name":"测试"}` || r.URL.RequestURI() != "/api/people?test=1" {
			t.Error("request body or target changed")
		}
		http.SetCookie(w, &http.Cookie{Name: "anyi_session", Value: "updated", HttpOnly: true, Secure: true})
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"error":"来源不匹配"}`))
	}))
	defer upstream.Close()
	handler, err := bridge(upstream.URL, upstream.Client().Transport)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/people?test=1", strings.NewReader(`{"name":"测试"}`))
	r.Header.Set("Cookie", "anyi_session=test-session")
	r.Header.Set("X-Community", "7")
	r.Header.Set("Origin", "https://untrusted.example")
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	r.Header.Set("X-WX-OPENID", "cloud-identity")
	r.Header.Set("X-Forwarded-Host", "attacker.example")
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	if w.Code != 403 || !strings.Contains(w.Body.String(), "来源不匹配") || len(w.Result().Cookies()) != 1 {
		t.Fatalf("upstream response was not preserved: %d", w.Code)
	}
}

func TestBridgeRejectsInvalidTargetsAndPaths(t *testing.T) {
	for _, target := range []string{"", "http://example.com", "https://a:b@example.com", "https://example.com/path", "https://example.com?token=x"} {
		if _, err := bridge(target, nil); err == nil {
			t.Errorf("accepted target %q", target)
		}
	}
	handler, err := bridge("https://example.com", nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{"/", "/family", "/api/../private", "/api/%2e%2e/private", "/api/%252e%252e/private"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", target, nil))
		if w.Code != 404 {
			t.Errorf("path %q returned %d", target, w.Code)
		}
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/livez", nil))
	if w.Code != 204 {
		t.Errorf("liveness returned %d", w.Code)
	}
}
