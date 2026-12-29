package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"anyi/internal/postgres"
	"anyi/internal/video"
	"github.com/jackc/pgx/v5"
)

type fakeVideo struct {
	hls                             string
	hlsCalls                        int
	apply, commit, process, deleted int
	unavailable, failed             bool
	base                            string
}

func (v *fakeVideo) HLS(context.Context, string, time.Time) (string, error) {
	v.hlsCalls++
	if v.hls == "" {
		return "", video.ErrConfiguration
	}
	return v.hls, nil
}

func (v *fakeVideo) Check(context.Context) error {
	if v.unavailable {
		return video.ErrConfiguration
	}
	return nil
}
func (v *fakeVideo) Host() string             { return "media.example.com" }
func (v *fakeVideo) Limits() (int64, float64) { return 5 << 30, 1800 }
func (v *fakeVideo) Apply(_ context.Context, ext, key string, size int64) (video.Upload, error) {
	v.apply++
	var uploadID string
	if size > 5<<20 {
		uploadID = "test-parts"
	}
	return video.Upload{Domain: "media.example.com", UploadID: uploadID, Session: "private-session-" + key, Bucket: "test-123456", Region: "ap-guangzhou", Key: key + "." + ext, SecretID: "temporary", SecretKey: "temporary", Token: "temporary-token", Start: time.Now().Unix(), Expires: time.Now().Add(time.Hour).Unix()}, nil
}
func (v *fakeVideo) Commit(_ context.Context, s string) (string, error) {
	v.commit++
	return "cloud-" + s, nil
}
func (v *fakeVideo) Process(_ context.Context, id, key string, size int64, session string) (string, error) {
	v.process++
	return "task-" + key, nil
}
func (v *fakeVideo) Inspect(context.Context, string, string) (video.Media, error) {
	return video.Media{Ready: !v.failed, Failed: v.failed, Path: "/protected/video.mp4", Cover: "/protected/cover.jpg", Duration: 60, Size: 1000}, nil
}
func (v *fakeVideo) Delete(context.Context, string, string) error { v.deleted++; return nil }
func (v *fakeVideo) Playback(p, c string, now time.Time) (video.Playback, error) {
	return video.Playback{URL: v.base + "/test-video.webm", Cover: "", Expires: now.Add(5 * time.Minute).Unix()}, nil
}

type videoFixture struct {
	tx                                        pgx.Tx
	provider                                  *fakeVideo
	server                                    server
	site, other, first, second, third, worker int
}

func videosFixture(t *testing.T) videoFixture {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires TEST_DATABASE_URL")
	}
	ctx := t.Context()
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close(context.Background()) })
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { tx.Rollback(context.Background()) })
	if err = postgres.Migrate(ctx, tx); err != nil {
		t.Fatal(err)
	}
	f := videoFixture{tx: tx, provider: &fakeVideo{}}
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(tx.QueryRow(ctx, "INSERT INTO community.sites(name) VALUES('视频测试社区') RETURNING id").Scan(&f.site))
	must(tx.QueryRow(ctx, "INSERT INTO community.sites(name) VALUES('另一视频社区') RETURNING id").Scan(&f.other))
	var admin int
	must(tx.QueryRow(ctx, `INSERT INTO community.accounts(name,username,password_hash,root) VALUES('视频管理员','video.admin',$1,true) RETURNING id`, testPassword(t)).Scan(&admin))
	must(tx.QueryRow(ctx, `INSERT INTO community.accounts(name,username,password_hash) VALUES('照护员','video.worker',$1) RETURNING id`, testPassword(t)).Scan(&f.worker))
	_, err = tx.Exec(ctx, "INSERT INTO community.sessions(digest,account,expires) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')", digest("video-admin"), admin, digest("video-worker"), f.worker)
	must(err)
	_, err = tx.Exec(ctx, "INSERT INTO community.memberships(account,site,role) VALUES($1,$2,'staff')", f.worker, f.site)
	must(err)
	for i, dst := range []*int{&f.first, &f.second, &f.third} {
		site := f.site
		if i == 2 {
			site = f.other
		}
		must(tx.QueryRow(ctx, `INSERT INTO community.residents(site,name,sex,age,area,living,registered,token) VALUES($1,$2,'男',70,'测试小区','与子女同住',current_date,$3) RETURNING id`, site, []string{"视频甲", "视频乙", "视频丙"}[i], fmt.Sprintf("video-token-%d", i)).Scan(dst))
		_, err = tx.Exec(ctx, `INSERT INTO community.devices(resident,label,secret,paired,expires) VALUES($1,'测试家属',$2,true,now()+interval '1 day')`, *dst, digest(fmt.Sprintf("family-%d", i)))
		must(err)
	}
	_, err = tx.Exec(ctx, `INSERT INTO community.caregivers(site,account,residents,weekdays,holidays,buffer,services) VALUES($1,$2,$3,'{1,2,3,4,5,6,7}','{}',0,'{}')`, f.site, f.worker, []int{f.first})
	must(err)
	f.server = server{db: tx, media: f.provider, origin: "http://localhost"}
	return f
}
func (f videoFixture) call(t *testing.T, method, path, cookie string, site int, body any, want int) []byte {
	t.Helper()
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(method, "http://localhost"+path, bytes.NewReader(b))
	req.RemoteAddr = "127.0.0.1:1234"
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Community", strconv.Itoa(site))
	req.Header.Set("Cookie", cookie)
	out := httptest.NewRecorder()
	f.server.routes().ServeHTTP(out, req)
	if out.Code != want {
		t.Fatalf("%s %s status %d want %d: %s", method, path, out.Code, want, out.Body.String())
	}
	return out.Body.Bytes()
}
func (f videoFixture) family(t *testing.T, n int, mode string, id, status int) []byte {
	resident := []int{f.first, f.second, f.third}[n]
	return f.call(t, "POST", "/api/family", fmt.Sprintf("anyi_device_%d=family-%d", resident, n), 0, map[string]any{"token": fmt.Sprintf("video-token-%d", n), "mode": mode, "videoID": id, "resident": f.first}, status)
}
func TestVideosPermissionsAndLifecycle(t *testing.T) {
	f := videosFixture(t)
	ctx := t.Context()
	create := func(residents []int, cookie string, status int) int {
		t.Helper()
		raw := f.call(t, "POST", "/api/videos", cookie, f.site, map[string]any{"title": "八段锦练习", "recorded": "2026-12-28", "residents": residents, "filename": "exercise.mov", "size": 1000}, status)
		var out struct{ ID int }
		_ = json.Unmarshal(raw, &out)
		if bytes.Contains(raw, []byte("private-session")) {
			t.Fatal("cloud session leaked")
		}
		return out.ID
	}
	create([]int{f.first, f.second}, "anyi_session=video-admin", 400)
	create(nil, "anyi_session=video-admin", 400)
	create([]int{f.third}, "anyi_session=video-admin", 404)
	create([]int{f.second}, "anyi_session=video-worker", 404)
	if f.provider.apply != 0 {
		t.Fatal("unauthorized upload called cloud")
	}
	id := create([]int{f.first}, "anyi_session=video-admin", 200)
	f.family(t, 0, "videoPlayback", id, 404)
	f.call(t, "POST", fmt.Sprintf("/api/videos/%d/playback", id), "anyi_session=video-worker", f.site, nil, 404)
	visibility := fmt.Sprintf("/api/videos/%d/visibility", id)
	f.call(t, "PUT", visibility, "anyi_session=video-admin", f.site, map[string]any{"residents": []int{f.first}, "confirmed": true}, 409)
	f.call(t, "POST", fmt.Sprintf("/api/videos/%d/complete", id), "anyi_session=video-admin", f.site, map[string]any{"fileID": "someone-elses-video"}, 200)
	advance := func() {
		t.Helper()
		if _, e := f.tx.Exec(ctx, "UPDATE community.videos SET next_check=now() WHERE id=$1", id); e != nil {
			t.Fatal(e)
		}
		if _, e := tickVideo(ctx, f.tx, f.provider); e != nil {
			t.Fatal(e)
		}
	}
	for range 3 {
		advance()
	}
	var state, file string
	if e := f.tx.QueryRow(ctx, "SELECT state,file_id FROM community.videos WHERE id=$1", id).Scan(&state, &file); e != nil {
		t.Fatal(e)
	}
	if state != "ready" || strings.Contains(file, "someone-else") {
		t.Fatal("wrong processing result", state)
	}
	f.call(t, "POST", fmt.Sprintf("/api/videos/%d/playback", id), "anyi_session=video-admin", f.site, nil, 200)
	f.call(t, "PUT", visibility, "anyi_session=video-admin", f.site, map[string]any{"residents": []int{f.first}}, 409)
	f.call(t, "PUT", visibility, "anyi_session=video-admin", f.site, map[string]any{"residents": []int{f.third}, "confirmed": true}, 400)
	f.call(t, "PUT", visibility, "anyi_session=video-admin", f.site, map[string]any{"residents": []int{f.first}, "confirmed": true}, 200)
	var grant video.Playback
	if err := json.Unmarshal(f.family(t, 0, "videoPlayback", id, 200), &grant); err != nil || grant.HLS != "" || grant.URL == "" {
		t.Fatal("MP4 fallback missing", err)
	}
	f.provider.hls = "https://media.example.com/view-1.m3u8"
	if err := json.Unmarshal(f.family(t, 0, "videoPlayback", id, 200), &grant); err != nil || grant.HLS != f.provider.hls || grant.URL == "" {
		t.Fatal("HLS grant missing", err)
	}
	if _, e := f.tx.Exec(ctx, `INSERT INTO community.devices(resident,label,secret,paired,expires) VALUES($1,'第二位家属',$2,true,now()+interval '1 day')`, f.first, digest("second-device")); e != nil {
		t.Fatal(e)
	}
	second := func(status int) {
		f.call(t, "POST", "/api/family", fmt.Sprintf("anyi_device_%d=second-device", f.first), 0, map[string]any{"token": "video-token-0", "mode": "videoPlayback", "videoID": id}, status)
	}
	second(200)
	if _, e := f.tx.Exec(ctx, "DELETE FROM community.devices WHERE secret=$1", digest("second-device")); e != nil {
		t.Fatal(e)
	}
	second(401)
	f.family(t, 0, "videoPlayback", id, 200)
	f.family(t, 1, "videoPlayback", id, 404)
	f.family(t, 2, "videoPlayback", id, 404)
	var page videoPage
	if e := json.Unmarshal(f.family(t, 0, "videos", 0, 200), &page); e != nil {
		t.Fatal(e)
	}
	if len(page.Items) != 1 || len(page.Items[0].Residents) != 0 {
		t.Fatal("wrong family list")
	}
	if e := json.Unmarshal(f.family(t, 1, "videos", 0, 200), &page); e != nil || len(page.Items) != 0 {
		t.Fatal("unshared video listed")
	}
	f.call(t, "POST", "/api/family", "", 0, map[string]any{"token": "video-token-0", "mode": "videos"}, 401)
	// Revoking sharing must stop new playback grants immediately.
	calls := f.provider.hlsCalls
	f.call(t, "PUT", visibility, "anyi_session=video-admin", f.site, map[string]any{"residents": []int{}}, 200)
	f.family(t, 0, "videoPlayback", id, 404)
	if f.provider.hlsCalls != calls {
		t.Fatal("signed HLS after revocation")
	}
	f.call(t, "PUT", visibility, "anyi_session=video-admin", f.site, map[string]any{"residents": []int{f.first}, "confirmed": true}, 200)
	f.provider.unavailable = true
	f.family(t, 0, "videoPlayback", id, 503)
	f.provider.unavailable = false
	_, err := f.tx.Exec(ctx, "UPDATE community.devices SET expires=now()-interval '1 second' WHERE resident=$1", f.first)
	if err != nil {
		t.Fatal(err)
	}
	f.family(t, 0, "videoPlayback", id, 401)
	f.call(t, "DELETE", fmt.Sprintf("/api/videos/%d", id), "anyi_session=video-admin", f.site, nil, 200)
	f.call(t, "POST", fmt.Sprintf("/api/videos/%d/complete", id), "anyi_session=video-admin", f.site, nil, 409)
	advance()
	if f.provider.deleted != 1 {
		t.Fatal("cloud media not deleted")
	}
	f.call(t, "POST", fmt.Sprintf("/api/videos/%d/playback", id), "anyi_session=video-admin", f.site, nil, 404)
	// Assigned caregivers can upload for their own resident.
	id = create([]int{f.first}, "anyi_session=video-worker", 200)
	_, err = f.tx.Exec(ctx, "UPDATE community.videos SET upload_expires=now()-interval '1 second' WHERE id=$1", id)
	if err != nil {
		t.Fatal(err)
	}
	f.call(t, "POST", fmt.Sprintf("/api/videos/%d/complete", id), "anyi_session=video-worker", f.site, nil, 409)
	advance()
	if err = f.tx.QueryRow(ctx, "SELECT state FROM community.videos WHERE id=$1", id).Scan(&state); err != nil || state != "failed" {
		t.Fatal("stale upload not expired")
	}
}

// Browser test uses only generated sample media and an isolated transaction.
func TestVideoBrowser(t *testing.T) {
	if os.Getenv("VIDEO_BROWSER") != "1" {
		t.Skip("set VIDEO_BROWSER=1")
	}
	t.Chdir("../..")
	f := videosFixture(t)
	ctx := t.Context()
	var id int
	err := f.tx.QueryRow(ctx, `INSERT INTO community.videos(site,title,category,recorded,creator,upload_key,expected_size,file_id,state,media_path,cover_path,duration) SELECT $1,'八段锦练习','八段锦',current_date,id,'browser-video',1000,'browser-file','ready','/test-video.webm','',60 FROM community.accounts WHERE username='video.admin' RETURNING id`, f.site).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.tx.Exec(ctx, `INSERT INTO community.video_residents(video,resident,site) VALUES($1,$2,$3)`, id, f.first, f.site)
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewUnstartedServer(nil)
	base := "http://" + ts.Listener.Addr().String()
	f.provider.base = base
	f.server.origin = base
	h := f.server.routes()
	var mu sync.Mutex
	ts.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { mu.Lock(); defer mu.Unlock(); h.ServeHTTP(w, r) })
	ts.Start()
	defer ts.Close()
	out, err := exec.Command("node", "tests/videos.mjs", base, strconv.Itoa(f.site), strconv.Itoa(f.first), strconv.Itoa(id)).CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	t.Log(string(out))
}

type deletingPackager struct {
	tx      pgx.Tx
	stop    context.CancelFunc
	cleaned string
}

func (*deletingPackager) HLSEnabled() bool { return true }
func (h *deletingPackager) PackageHLS(ctx context.Context, path string, _ int64) error {
	// A delete finishes while the last segment is still in flight.
	_, err := h.tx.Exec(ctx, "UPDATE community.videos SET state='deleted' WHERE media_path=$1", path)
	return err
}
func (h *deletingPackager) DeleteHLS(_ context.Context, path string) error {
	h.cleaned = path
	h.stop()
	return nil
}
func TestVideoDeleteDuringPackaging(t *testing.T) {
	f := videosFixture(t)
	ctx, stop := context.WithTimeout(t.Context(), 3*time.Second)
	defer stop()
	path := "videos/ABCDEFGHIJKLMNOPQRSTUVWXYZ/play.mp4"
	_, err := f.tx.Exec(ctx, `INSERT INTO community.videos(site,title,recorded,creator,upload_key,expected_size,state,media_path,size_bytes)
 VALUES($1,'打包测试',current_date,$2,'packaging-test',1234,'ready',$3,1234)`, f.site, f.worker, path)
	if err != nil {
		t.Fatal(err)
	}
	h := &deletingPackager{tx: f.tx, stop: stop}
	runPackaging(ctx, f.tx, h)
	if h.cleaned != path {
		t.Fatal("late HLS objects were not cleaned up")
	}
}
