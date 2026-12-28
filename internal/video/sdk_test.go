package video

import (
	"context"
	"encoding/json"
	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common"
	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common/profile"
	vod "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/vod/v20180717"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type vodTransport struct {
	t         *testing.T
	unsafe    bool
	source    string
	size      int64
	duration  float64
	processed bool
	processes int
}

func (f *vodTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	f.t.Helper()
	var req map[string]any
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		f.t.Fatal(err)
	}
	if req["SubAppId"] != float64(123) {
		f.t.Fatal("missing dedicated VOD app")
	}
	var data any
	switch r.Header.Get("X-TC-Action") {
	case "DescribeVodDomains":
		domains := []any{map[string]any{"Domain": "care.example.com", "HTTPSConfig": map[string]string{"CloudCertId": "test-cert"}, "UrlSignatureAuthPolicy": map[string]string{"Status": "Enabled", "EncryptedKey": "testkey123"}}}
		if f.unsafe {
			domains = append(domains, map[string]any{"Domain": "default.example.com", "UrlSignatureAuthPolicy": map[string]string{"Status": "Disabled"}})
		}
		data = map[string]any{"TotalCount": len(domains), "DomainSet": domains}
	case "ApplyUpload":
		if req["MediaType"] != "mov" || req["SourceContext"] != "task-key" {
			f.t.Fatal("missing upload ownership context")
		}
		data = map[string]any{"StorageBucket": "test-123", "StorageRegion": "ap-guangzhou", "VodSessionKey": "private-session", "MediaStoragePath": "/private/source.mov", "TempCertificate": map[string]any{"SecretId": "temporary-id", "SecretKey": "temporary-key", "Token": "temporary-token", "ExpiredTime": time.Now().Add(time.Hour).Unix()}}
	case "CommitUpload":
		if req["VodSessionKey"] != "private-session" {
			f.t.Fatal("commit must use server session")
		}
		data = map[string]any{"FileId": "file-1"}
	case "DescribeMediaInfos":
		item := map[string]any{"BasicInfo": map[string]any{"SourceInfo": map[string]any{"SourceContext": f.source}, "CoverUrl": "https://care.example.com/a/cover.jpg"}, "MetaData": map[string]any{"Duration": f.duration, "Size": f.size, "VideoStreamSet": []any{map[string]string{"Codec": "hevc"}}}}
		if f.processed {
			item["TranscodeInfo"] = map[string]any{"TranscodeSet": []any{map[string]any{"Definition": 100, "Container": "mp4", "Duration": 60, "Size": 900, "Url": "https://care.example.com/a/video.mp4", "VideoStreamSet": []any{map[string]string{"Codec": "h264"}}, "AudioStreamSet": []any{map[string]string{"Codec": "aac"}}}}}
		}
		data = map[string]any{"MediaInfoSet": []any{item}}
	case "ProcessMedia":
		f.processes++
		if req["FileId"] != "file-1" || req["SessionContext"] != "task-key" || req["MediaProcessTask"] == nil {
			f.t.Fatal("invalid transcode request")
		}
		data = map[string]any{"TaskId": "process-1"}
	case "DescribeTaskDetail":
		data = map[string]any{"Status": "FINISH", "ProcedureTask": map[string]any{"FileId": "file-1", "ErrCode": 0, "MediaProcessResultSet": []any{map[string]any{"TranscodeTask": map[string]any{"Status": "SUCCESS"}}}}}
	case "DeleteMedia":
		if req["FileId"] != "file-1" || req["DeleteParts"] != nil {
			f.t.Fatal("must delete entire cloud asset")
		}
		data = map[string]any{}
	default:
		f.t.Fatalf("unexpected SDK action %s", r.Header.Get("X-TC-Action"))
	}
	b, _ := json.Marshal(map[string]any{"Response": data})
	return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
}
func TestTencentSDKContract(t *testing.T) {
	client, err := vod.NewClient(common.NewCredential("test-id", "test-secret"), "ap-guangzhou", profile.NewClientProfile())
	if err != nil {
		t.Fatal(err)
	}
	transport := &vodTransport{t: t, source: "task-key", size: 1000, duration: 60}
	client.WithHttpTransport(transport)
	v := &Tencent{client: client, app: 123, transcode: 100, snapshot: 10, host: "care.example.com", key: "testkey123", maxBytes: 512 << 20, maxSeconds: 1200}
	ctx := context.Background()
	if e := v.Check(ctx); e != nil {
		t.Fatal(e)
	}
	transport.unsafe = true
	v.checked = time.Time{}
	if e := v.Check(ctx); e == nil {
		t.Fatal("unsigned default domain accepted")
	}
	transport.unsafe = false
	u, e := v.Apply(ctx, "mov", "task-key")
	if e != nil || u.Session != "private-session" || u.Key != "/private/source.mov" {
		t.Fatal("apply failed", e)
	}
	id, e := v.Commit(ctx, u.Session)
	if e != nil || id != "file-1" {
		t.Fatal("commit failed", e)
	}
	task, e := v.Process(ctx, id, "task-key", 1000)
	if e != nil || task != "process-1" {
		t.Fatal("process failed", e)
	}
	transport.processed = true
	m, e := v.Inspect(ctx, id, task)
	if e != nil || !m.Ready || m.Path != "/a/video.mp4" || m.Cover != "/a/cover.jpg" {
		t.Fatal("inspect failed", e)
	}
	task, e = v.Process(ctx, id, "task-key", 1000)
	if e != nil || task != "completed" || transport.processes != 1 {
		t.Fatal("reprocessed a completed asset")
	}
	transport.source = "someone-else"
	if _, e = v.Process(ctx, id, "task-key", 1000); e == nil {
		t.Fatal("accepted another upload's cloud context")
	}
	transport.source = "task-key"
	transport.size = 1001
	if _, e = v.Process(ctx, id, "task-key", 1000); e != ErrLimits {
		t.Fatal("actual size was not checked")
	}
	transport.size = 1000
	transport.duration = 1201
	if _, e = v.Process(ctx, id, "task-key", 1000); e != ErrLimits {
		t.Fatal("duration was not checked")
	}
	if e = v.Delete(ctx, id); e != nil {
		t.Fatal(e)
	}
}
