package video

import (
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	cos "github.com/tencentyun/cos-go-sdk-v5"
)

type cloudStub struct {
	t                          *testing.T
	v                          *Tencent
	name, codec                string
	duration                   float64
	public, transcode, wrong   bool
	submitted, copies, deletes int
}

const testSize = 6 << 20

func (f *cloudStub) RoundTrip(r *http.Request) (*http.Response, error) {
	t := f.t
	response := &http.Response{StatusCode: 200, Header: make(http.Header), Request: r}
	var body string
	if r.Host == f.v.Host() || r.URL.Host == f.v.Host() {
		switch {
		case r.URL.Query().Has("acl"):
			body = "<AccessControlPolicy><Owner><ID>owner</ID></Owner><AccessControlList>"
			if f.public {
				body += "<Grant><Grantee><URI>AllUsers</URI></Grantee><Permission>READ</Permission></Grant>"
			}
			body += "</AccessControlList></AccessControlPolicy>"
		case r.URL.Query().Has("policy"):
			response.StatusCode = 404
			body = "<Error><Code>NoSuchBucketPolicy</Code></Error>"
		case r.URL.Query().Has("uploads"):
			body = "<InitiateMultipartUploadResult><UploadId>parts</UploadId></InitiateMultipartUploadResult>"
		case r.Method == "HEAD":
			if strings.HasPrefix(r.URL.Path, "/staging/") {
				response.StatusCode = 404
			} else {
				response.Header.Set("ETag", "etag")
				response.ContentLength = testSize
			}
		case r.Method == "PUT":
			if r.Header.Get("x-cos-copy-source") == "" {
				t.Fatal("not a COS copy")
			}
			f.copies++
			body = "<CopyObjectResult><ETag>copied</ETag></CopyObjectResult>"
		case r.Method == "DELETE":
			f.deletes++
		default:
			t.Fatal(r.Method, r.URL.Path)
		}
	} else {
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatal(err)
		}
		var data any
		switch r.Header.Get("X-TC-Action") {
		case "GetFederationToken":
			policy, e := url.QueryUnescape(req["Policy"].(string))
			if e != nil || !json.Valid([]byte(policy)) || !strings.Contains(policy, "care-123456/incoming/"+f.name) || strings.ContainsAny(policy, "*") || strings.Contains(policy, "GetObject") {
				t.Fatal(policy)
			}
			data = map[string]any{"ExpiredTime": 4102444800, "Credentials": map[string]string{"TmpSecretId": "temp", "TmpSecretKey": "short", "Token": "ticket"}}
		case "DescribeMediaMetaData":
			data = map[string]any{"MetaData": map[string]any{"Container": "mov,mp4,m4a,3gp,3g2,mj2", "Size": testSize, "Duration": f.duration, "VideoStreamSet": []any{map[string]any{"Codec": f.codec, "Width": 720, "Height": 1280, "Fps": 30}}, "AudioStreamSet": []any{map[string]string{"Codec": "aac"}}}}
		case "ProcessMedia":
			jobs := req["MediaProcessTask"].(map[string]any)
			if (jobs["TranscodeTaskSet"] != nil) != f.transcode || jobs["SnapshotByTimeOffsetTaskSet"] == nil || req["SessionId"] == nil {
				t.Fatal(jobs)
			}
			f.submitted++
			data = map[string]string{"TaskId": "task"}
		case "DescribeTaskDetail":
			input := f.v.input("staging/" + f.name)
			if f.wrong {
				input.CosInputInfo.Object = ptr("/someone-else")
			}
			data = map[string]any{"Status": "FINISH", "WorkflowTask": map[string]any{"InputInfo": input, "MediaProcessResultSet": []any{map[string]any{"SnapshotByTimeOffsetTask": map[string]string{"Status": "SUCCESS"}}}}}
		default:
			t.Fatal("unexpected action", r.Header)
		}
		buf, e := json.Marshal(map[string]any{"Response": data})
		if e != nil {
			t.Fatal(e)
		}
		body = string(buf)
	}
	response.Body = io.NopCloser(strings.NewReader(body))
	return response, nil
}

func TestCOSMPSContract(t *testing.T) {
	v := configured(t)
	key := rand.Text()
	ctx := t.Context()
	f := &cloudStub{t: t, v: v, name: key + ".mp4", codec: "hevc", duration: 1800, transcode: true}
	v.sts.WithHttpTransport(f)
	v.mps.WithHttpTransport(f)
	v.store = cos.NewClient(&cos.BaseURL{BucketURL: &url.URL{Scheme: "https", Host: v.Host()}}, &http.Client{Transport: f})
	f.public = true
	if v.Check(ctx) == nil {
		t.Fatal("public bucket accepted")
	}
	f.public = false
	u, e := v.Apply(ctx, "mp4", key, testSize)
	if e != nil || u.UploadID != "parts" || u.Token != "ticket" {
		t.Fatal("upload", e)
	}
	name, e := v.Commit(ctx, u.Session)
	if e != nil || name != f.name {
		t.Fatal(e)
	}
	if _, e := v.Process(ctx, name, rand.Text(), testSize, key); e == nil {
		t.Fatal("foreign key")
	}
	f.duration = 1800.1
	if _, e := v.Process(ctx, name, key, testSize, key); e != ErrLimits || f.submitted != 0 {
		t.Fatal("duration", e)
	}
	f.duration = 1800
	task, e := v.Process(ctx, name, key, testSize, key)
	if e != nil || task != "task" {
		t.Fatal("process", e)
	}
	if m, e := v.Inspect(ctx, name, task); e != nil || !m.Failed {
		t.Fatal("HEVC output", e)
	}
	f.codec = "h264"
	f.wrong = true
	if m, e := v.Inspect(ctx, name, task); e != nil || !m.Failed {
		t.Fatal("wrong input", e)
	}
	f.wrong = false
	if m, e := v.Inspect(ctx, name, task); e != nil || !m.Ready || m.Duration != 1800 {
		t.Fatal("inspect", e)
	}
	f.transcode = false
	if _, e := v.Process(ctx, name, key, testSize, key); e != nil || f.copies != 4 {
		t.Fatal("skip transcode", e, f.copies)
	}
	if e := v.Delete(ctx, name, task); e != nil || f.deletes != 4 {
		t.Fatal("cleanup", e)
	}
}
