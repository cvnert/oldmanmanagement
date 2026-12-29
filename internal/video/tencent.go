package video

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common"
	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common/profile"
	mps "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/mps/v20190612"
	sts "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/sts/v20180813"
	cos "github.com/tencentyun/cos-go-sdk-v5"
)

var ErrLimits = errors.New("视频超过大小或时长限制")
var ErrConfiguration = errors.New("视频服务配置未就绪，请联系管理员")
var sourceName = regexp.MustCompile("^[A-Z2-7]{26}[.](mp4|mov|m4v|webm)$")
var playbackName = regexp.MustCompile("^videos/([A-Z2-7]{26})/play[.]mp4$")

const maxVideoSeconds = 30 * 60

type Tencent struct {
	ffmpeg, cdnHost, cdnKey    string
	store                      *cos.Client
	delivery                   *cos.Client
	domain                     string
	sts                        *sts.Client
	mps                        *mps.Client
	bucket, region, id, secret string
	transcode, snapshot        uint64
	maxBytes                   int64
	maxSeconds                 float64
}

func value[T any](p *T) (v T) {
	if p != nil {
		return *p
	}
	return
}
func ptr[T any](v T) *T { return &v }

func FromEnv() (Provider, error) {
	if os.Getenv("VIDEOS_ENABLED") != "1" {
		return nil, nil
	}
	v := &Tencent{bucket: os.Getenv("VIDEO_COS_BUCKET"), region: os.Getenv("VIDEO_COS_REGION"), id: os.Getenv("VIDEO_SECRET_ID"), secret: os.Getenv("VIDEO_SECRET_KEY"), maxBytes: 5 << 30, maxSeconds: maxVideoSeconds}
	if !regexp.MustCompile("^[a-z0-9][a-z0-9-]*-[0-9]+$").MatchString(v.bucket) || !regexp.MustCompile("^[a-z]+-[a-z0-9-]+$").MatchString(v.region) || v.id == "" || v.secret == "" {
		return nil, ErrConfiguration
	}
	for k, d := range map[string]*uint64{"MPS_TRANSCODE_DEFINITION": &v.transcode, "MPS_SNAPSHOT_DEFINITION": &v.snapshot} {
		n, e := strconv.ParseUint(os.Getenv(k), 10, 63)
		if e != nil || n == 0 {
			return nil, fmt.Errorf("请配置 %s", k)
		}
		*d = n
	}
	if x := os.Getenv("VIDEO_MAX_BYTES"); x != "" {
		n, e := strconv.ParseInt(x, 10, 64)
		if e != nil || n <= 0 || n > v.maxBytes {
			return nil, ErrConfiguration
		}
		v.maxBytes = n
	}
	if x := os.Getenv("VIDEO_MAX_SECONDS"); x != "" {
		n, e := strconv.Atoi(x)
		if e != nil || n <= 0 || n > maxVideoSeconds {
			return nil, ErrConfiguration
		}
		v.maxSeconds = float64(n)
	}
	creds := common.NewCredential(v.id, v.secret)
	profileForAPI := func() *profile.ClientProfile { p := profile.NewClientProfile(); p.HttpProfile.ReqTimeout = 8; return p }
	var err error
	v.sts, err = sts.NewClient(creds, v.region, profileForAPI())
	if err != nil {
		return nil, err
	}
	v.mps, err = mps.NewClient(creds, v.region, profileForAPI())
	if err != nil {
		return nil, err
	}
	v.store = v.cosClient(8 * time.Second)
	v.ffmpeg = os.Getenv("VIDEO_HLS_FFMPEG")
	v.cdnHost = os.Getenv("VIDEO_CDN_DOMAIN")
	v.cdnKey = os.Getenv("VIDEO_CDN_KEY")
	if v.cdnHost != "" && (v.cdnHost != "cdn.cvnert.com.cn" || !regexp.MustCompile("^[a-zA-Z0-9]{24,32}$").MatchString(v.cdnKey)) {
		return nil, ErrConfiguration
	}
	v.domain = os.Getenv("VIDEO_COS_DOMAIN")
	if v.domain != "" && (len(v.domain) > 253 || !regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`).MatchString(v.domain)) {
		return nil, ErrConfiguration
	}
	// Sign for the actual client host. Bucket management and copies use the native endpoint.
	v.delivery = cos.NewClient(&cos.BaseURL{BucketURL: &url.URL{Scheme: "https", Host: v.Host()}}, nil)
	return v, nil
}
func (v *Tencent) cosClient(timeout time.Duration) *cos.Client {
	return cos.NewClient(&cos.BaseURL{BucketURL: &url.URL{Scheme: "https", Host: v.bucketHost()}}, &http.Client{Timeout: timeout, Transport: &cos.AuthorizationTransport{SecretID: v.id, SecretKey: v.secret}})
}

func (v *Tencent) Host() string {
	if v.domain != "" {
		return v.domain
	}
	return v.bucketHost()
}
func (v *Tencent) bucketHost() string       { return v.bucket + ".cos." + v.region + ".myqcloud.com" }
func (v *Tencent) Limits() (int64, float64) { return v.maxBytes, v.maxSeconds }

// Require a dedicated private bucket. Reject public ACLs and bucket policy grants.
func (v *Tencent) Check(ctx context.Context) error {
	acl, _, e := v.store.Bucket.GetACL(ctx)
	if e != nil || acl.Owner == nil || acl.Owner.ID == "" {
		return ErrConfiguration
	}
	for _, g := range acl.AccessControlList {
		if g.Grantee == nil || g.Grantee.URI != "" || g.Grantee.ID != acl.Owner.ID {
			return ErrConfiguration
		}
	}
	pol, r, e := v.store.Bucket.GetPolicy(ctx)
	if e != nil {
		if r != nil && r.StatusCode == 404 {
			return nil
		}
		return ErrConfiguration
	}
	for _, s := range pol.Statement {
		if !strings.EqualFold(s.Effect, "deny") {
			return ErrConfiguration
		}
	}
	return nil
}

func (v *Tencent) Apply(ctx context.Context, ext, key string, size int64) (Upload, error) {
	name := key + "." + ext
	if !sourceName.MatchString(name) || size <= 0 || size > v.maxBytes {
		return Upload{}, ErrLimits
	}
	object := "incoming/" + name
	actions := `"name/cos:PutObject"`
	if size > 5<<20 {
		actions = `"name/cos:UploadPart","name/cos:CompleteMultipartUpload","name/cos:AbortMultipartUpload"`
	}
	app := v.bucket[strings.LastIndex(v.bucket, "-")+1:]
	policy := fmt.Sprintf(`{"version":"2.0","statement":[{"effect":"allow","action":[%s],"resource":["qcs::cos:%s:uid/%s:%s/%s"]}]}`, actions, v.region, app, v.bucket, object)
	q := sts.NewGetFederationTokenRequest()
	q.Name = ptr("CareVideo")
	q.Policy = ptr(url.QueryEscape(policy))
	q.DurationSeconds = ptr(uint64(7200))
	start := time.Now().Unix()
	r, e := v.sts.GetFederationTokenWithContext(ctx, q)
	if e != nil {
		return Upload{}, e
	}
	if r.Response == nil || r.Response.Credentials == nil {
		return Upload{}, ErrConfiguration
	}
	c := r.Response.Credentials
	u := Upload{Domain: v.domain, Bucket: v.bucket, Region: v.region, Key: object, Session: name, SecretID: value(c.TmpSecretId), SecretKey: value(c.TmpSecretKey), Token: value(c.Token), Start: start, Expires: int64(value(r.Response.ExpiredTime))}
	if u.SecretID == "" || u.SecretKey == "" || u.Token == "" || u.Expires <= start {
		return Upload{}, ErrConfiguration
	}
	// Initialize here so the client never needs permission to list other multipart uploads.
	if size > 5<<20 {
		part, _, err := v.store.Object.InitiateMultipartUpload(ctx, object, nil)
		if err != nil {
			return Upload{}, err
		}
		if part.UploadID == "" {
			return Upload{}, ErrConfiguration
		}
		u.UploadID = part.UploadID
	}
	return u, nil
}
func (v *Tencent) Commit(_ context.Context, name string) (string, error) {
	if !sourceName.MatchString(name) {
		return "", ErrConfiguration
	}
	return name, nil
}
func (v *Tencent) copy(ctx context.Context, from, to, etag, contentType string) error {
	opts := &cos.ObjectCopyOptions{ObjectCopyHeaderOptions: &cos.ObjectCopyHeaderOptions{XCosCopySourceIfMatch: etag, XCosMetadataDirective: "Replaced", ContentType: contentType, CacheControl: "private, no-store"}}
	_, _, e := v.store.Object.Copy(ctx, to, v.bucketHost()+"/"+from, opts)
	return e
}
func (v *Tencent) Delete(ctx context.Context, name, task string) error {
	if !sourceName.MatchString(name) {
		return ErrConfiguration
	}
	// A running MPS job can recreate its outputs after a premature delete.
	if task != "" {
		done, _, err := v.finished(ctx, name, task)
		if err != nil {
			return err
		}
		if !done {
			return errors.New("等待处理任务结束后清理文件")
		}
	}
	dir := "videos/" + strings.Split(name, ".")[0] + "/"
	if v.HLSEnabled() {
		if err := v.DeleteHLS(ctx, dir+"play.mp4"); err != nil {
			return err
		}
	}
	for _, p := range []string{"incoming/" + name, "staging/" + name, dir + "play.mp4", dir + "cover.jpg"} {
		if _, e := v.store.Object.Delete(ctx, p); e != nil && !cos.IsNotFoundError(e) {
			return e
		}
	}
	return nil
}
func (v *Tencent) Playback(p, cover string, now time.Time) (Playback, error) {
	m := playbackName.FindStringSubmatch(p)
	if m == nil || cover != "videos/"+m[1]+"/cover.jpg" {
		return Playback{}, ErrConfiguration
	}
	const ttl = 5 * time.Minute
	sign := func(path string) (string, error) {
		u, e := v.delivery.Object.GetPresignedURL(context.Background(), http.MethodGet, path, v.id, v.secret, ttl, nil, true)
		if e != nil {
			return "", e
		}
		return u.String(), nil
	}
	u, e := sign(p)
	if e != nil {
		return Playback{}, e
	}
	c, e := sign(cover)
	if e != nil {
		return Playback{}, e
	}
	return Playback{URL: u, Cover: c, Expires: now.Add(ttl).Unix()}, nil
}
