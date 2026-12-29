package video

import (
	"crypto/rand"
	"net/url"
	"strings"
	"testing"
	"time"
)

func configured(t *testing.T) *Tencent {
	t.Helper()
	for k, x := range map[string]string{"VIDEOS_ENABLED": "1", "VIDEO_COS_DOMAIN": "", "VIDEO_SECRET_ID": "test-id", "VIDEO_SECRET_KEY": "test-secret", "VIDEO_COS_REGION": "ap-guangzhou", "VIDEO_COS_BUCKET": "care-123456", "MPS_TRANSCODE_DEFINITION": "100", "MPS_SNAPSHOT_DEFINITION": "200", "VIDEO_MAX_BYTES": "", "VIDEO_MAX_SECONDS": ""} {
		t.Setenv(k, x)
	}
	v, e := FromEnv()
	if e != nil {
		t.Fatal(e)
	}
	return v.(*Tencent)
}
func TestCustomDomain(t *testing.T) {
	configured(t)
	t.Setenv("VIDEO_COS_DOMAIN", "video.example.com")
	p, e := FromEnv()
	if e != nil {
		t.Fatal(e)
	}
	v := p.(*Tencent)
	dir := "videos/" + rand.Text() + "/"
	out, e := p.Playback(dir+"play.mp4", dir+"cover.jpg", time.Now())
	if e != nil || v.bucketHost() != "care-123456.cos.ap-guangzhou.myqcloud.com" || p.Host() != "video.example.com" {
		t.Fatal("bad endpoint", e)
	}
	for _, link := range []string{out.URL, out.Cover} {
		u, e := url.Parse(link)
		if e != nil || u.Host != p.Host() || u.Query().Get("q-header-list") != "host" {
			t.Fatal("wrong signed host")
		}
	}
	t.Setenv("VIDEO_COS_DOMAIN", "https://bad.example/path")
	if _, e := FromEnv(); e == nil {
		t.Fatal("invalid domain accepted")
	}
}
func TestPlaybackScope(t *testing.T) {
	v := configured(t)
	key := rand.Text()
	dir := "videos/" + key + "/"
	now := time.Now()
	p, e := v.Playback(dir+"play.mp4", dir+"cover.jpg", now)
	if e != nil || p.Expires != now.Unix()+300 {
		t.Fatal(e)
	}
	for _, s := range []string{p.URL, p.Cover} {
		u, e := url.Parse(s)
		if e != nil || u.Host != v.Host() || u.Scheme != "https" || u.Query().Get("q-signature") == "" || strings.Contains(s, v.secret) {
			t.Fatal("bad signature")
		}
	}
	for _, s := range []string{"incoming/" + key + ".mp4", "staging/" + key + ".mp4", dir + "../play.mp4", "videos/" + rand.Text() + "/play.mp4", "https://other/play.mp4"} {
		if _, e := v.Playback(s, dir+"cover.jpg", now); e == nil {
			t.Fatal(s)
		}
	}
	t.Setenv("VIDEO_MAX_SECONDS", "1801")
	if _, e := FromEnv(); e == nil {
		t.Fatal("invalid limit")
	}
	t.Setenv("VIDEOS_ENABLED", "0")
	if p, e := FromEnv(); p != nil || e != nil {
		t.Fatal("feature flag ignored")
	}
}
