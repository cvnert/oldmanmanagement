package video

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	cos "github.com/tencentyun/cos-go-sdk-v5"
)

func TestPlaylistIsolation(t *testing.T) {
	for _, bad := range []string{"../play.mp4", "https://example.com/t.ts", "seg00001.ts", "#EXT-X-KEY:METHOD=AES-128,URI=\"other\"\nseg00000.ts", "seg00000.ts?secret"} {
		if _, e := segments("#EXTM3U\n" + bad + "\n#EXT-X-ENDLIST\n"); e == nil {
			t.Fatalf("accepted %s", bad)
		}
	}
	if s, e := segments("#EXTM3U\n#EXTINF:5,\nseg00000.ts\n#EXTINF:3,\nseg00001.ts\n#EXT-X-ENDLIST\n"); e != nil || len(s) != 2 {
		t.Fatal(e)
	}
}
func TestSegmentAuthentication(t *testing.T) {
	v := configured(t)
	path := "videos/ABCDEFGHIJKLMNOPQRSTUVWXYZ/hls/seg00000.ts"
	for _, host := range []string{"", "cdn.cvnert.com.cn"} {
		v.cdnHost = host
		v.cdnKey = strings.Repeat("k", 32)
		link, e := v.segmentURL(t.Context(), path, time.Unix(1710000000, 0))
		if e != nil {
			t.Fatal(e)
		}
		u, e := url.Parse(link)
		if e != nil || u.Path != "/"+path || u.Query().Get("q-signature") == "" || strings.Contains(link, v.cdnKey) {
			t.Fatal("missing COS authorization")
		}
		if host != "" && (u.Host != host || u.Query().Get("t") != "1710000000" || u.Query().Has("sign") || len(u.Query().Get("cdnsign")) != 32) {
			t.Fatal("missing CDN authorization")
		}
	}
}

func TestUploadErrorRedactsCredentials(t *testing.T) {
	resp := &http.Response{StatusCode: 403, Header: make(http.Header)}
	resp.Header.Set("X-Cos-Request-Id", "trace-123")
	err := uploadError(&cos.Response{Response: resp}, &cos.ErrorResponse{Response: resp, Code: "AccessDenied", Message: "Authorization: secret", Resource: "/secret"})
	if strings.Contains(err.Error(), "secret") || !strings.Contains(err.Error(), "AccessDenied") || !strings.Contains(err.Error(), "trace-123") || !strings.Contains(err.Error(), "403") {
		t.Fatal(err)
	}
	err = uploadError(nil, &cos.RetryError{Errs: []error{&url.Error{URL: "https://secret", Err: context.DeadlineExceeded}}})
	if strings.Contains(err.Error(), "secret") || !strings.Contains(err.Error(), "timeout=true") {
		t.Fatal(err)
	}
}

type partialStore struct {
	t       *testing.T
	prefix  string
	cleaned bool
}

func (f *partialStore) RoundTrip(r *http.Request) (*http.Response, error) {
	status, body := 200, ""
	switch r.Method {
	case "HEAD":
		if r.URL.Path != "/"+f.prefix+"index.m3u8" {
			f.t.Fatalf("unexpected check %s", r.URL.Path)
		}
		status = 404
	case "GET":
		if r.URL.Query().Get("prefix") != f.prefix {
			f.t.Fatal("unscoped cleanup")
		}
		body = "<ListBucketResult><Contents><Key>" + f.prefix + "seg00000.ts</Key></Contents></ListBucketResult>"
	case "POST":
		b, _ := io.ReadAll(r.Body)
		if !r.URL.Query().Has("delete") || !strings.Contains(string(b), f.prefix+"seg00000.ts") || strings.Contains(string(b), "play.mp4") {
			f.t.Fatal("unexpected deletion")
		}
		f.cleaned = true
		body = "<DeleteResult/>"
	default:
		f.t.Fatalf("unexpected publication %s", r.Method)
	}
	return &http.Response{Request: r, StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
}
func TestFailedPackagingCleansIncompletePrefix(t *testing.T) {
	v := configured(t)
	dir := "videos/ABCDEFGHIJKLMNOPQRSTUVWXYZ/"
	store := &partialStore{t: t, prefix: dir + "hls/"}
	v.store = cos.NewClient(&cos.BaseURL{BucketURL: &url.URL{Scheme: "https", Host: v.Host()}}, &http.Client{Transport: store})
	// Simulate a previous partial upload and loss of a local segment.
	if err := v.publishHLS(t.Context(), dir+"play.mp4", t.TempDir(), nil, []string{"seg00000.ts"}); err == nil || !store.cleaned {
		t.Fatal("incomplete HLS was not removed", err)
	}
}
