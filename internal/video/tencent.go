package video

import (
	"context"
	"crypto/md5" // Tencent VOD's documented URL signing protocol.
	"crypto/rand"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common"
	"github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/common/profile"
	vod "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/vod/v20180717"
)

var ErrLimits = errors.New("视频超过大小或时长限制")
var ErrConfiguration = errors.New("视频服务配置未就绪，请联系管理员")

type Tencent struct {
	client                   *vod.Client
	app, transcode, snapshot uint64
	host, key                string
	maxBytes                 int64
	maxSeconds               float64
	mu                       sync.Mutex
	checked                  time.Time
}

func value[T any](p *T) (v T) {
	if p != nil {
		return *p
	}
	return
}
func ptr[T any](v T) *T { return &v }

// FromEnv does not create cloud resources. An omitted flag leaves videos disabled.
func FromEnv() (Provider, error) {
	if os.Getenv("VIDEOS_ENABLED") != "1" {
		return nil, nil
	}
	v := &Tencent{host: os.Getenv("VOD_PLAYBACK_HOST"), key: os.Getenv("VOD_PLAYBACK_KEY"), maxBytes: 512 << 20, maxSeconds: 1200}
	var err error
	if !regexp.MustCompile(`^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$`).MatchString(v.host) || !regexp.MustCompile(`^[a-zA-Z0-9]{8,40}$`).MatchString(v.key) {
		return nil, ErrConfiguration
	}
	for name, dst := range map[string]*uint64{"VOD_SUB_APP_ID": &v.app, "VOD_TRANSCODE_DEFINITION": &v.transcode, "VOD_SNAPSHOT_DEFINITION": &v.snapshot} {
		*dst, err = strconv.ParseUint(os.Getenv(name), 10, 64)
		if err != nil {
			return nil, fmt.Errorf("请配置 %s", name)
		}
	}
	if v.app == 0 || v.transcode == 0 {
		return nil, ErrConfiguration
	}
	if x := os.Getenv("VIDEO_MAX_BYTES"); x != "" {
		v.maxBytes, err = strconv.ParseInt(x, 10, 64)
		if err != nil || v.maxBytes <= 0 {
			return nil, ErrConfiguration
		}
	}
	if x := os.Getenv("VIDEO_MAX_SECONDS"); x != "" {
		n, e := strconv.ParseInt(x, 10, 32)
		if e != nil || n <= 0 {
			return nil, ErrConfiguration
		}
		v.maxSeconds = float64(n)
	}
	id, secret := os.Getenv("VOD_SECRET_ID"), os.Getenv("VOD_SECRET_KEY")
	if id == "" || secret == "" {
		return nil, ErrConfiguration
	}
	p := profile.NewClientProfile()
	p.HttpProfile.ReqTimeout = 8
	region := os.Getenv("VOD_REGION")
	if region == "" {
		region = "ap-guangzhou"
	}
	v.client, err = vod.NewClient(common.NewCredential(id, secret), region, p)
	return v, err
}
func (v *Tencent) Host() string             { return v.host }
func (v *Tencent) Limits() (int64, float64) { return v.maxBytes, v.maxSeconds }

// Check all application domains, including default domains. Cache success briefly.
// A dedicated VOD application avoids mixing private care videos with public media.
func (v *Tencent) Check(ctx context.Context) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	if time.Since(v.checked) < time.Minute {
		return nil
	}
	found := false
	for offset := uint64(0); ; offset += 100 {
		q := vod.NewDescribeVodDomainsRequest()
		q.SubAppId = &v.app
		q.Limit = ptr(uint64(100))
		q.Offset = &offset
		res, err := v.client.DescribeVodDomainsWithContext(ctx, q)
		if err != nil {
			return ErrConfiguration
		}
		if res.Response == nil {
			return ErrConfiguration
		}
		for _, d := range res.Response.DomainSet {
			if d == nil {
				continue
			}
			// Any configured distribution domain must require signed URLs.
			if d.UrlSignatureAuthPolicy == nil || value(d.UrlSignatureAuthPolicy.Status) != "Enabled" {
				return ErrConfiguration
			}
			if value(d.Domain) == v.host {
				if value(d.UrlSignatureAuthPolicy.EncryptedKey) != v.key || d.HTTPSConfig == nil {
					return ErrConfiguration
				}
				found = true
			}
		}
		if offset+100 >= value(res.Response.TotalCount) {
			break
		}
	}
	if !found {
		return ErrConfiguration
	}
	v.checked = time.Now()
	return nil
}
func (v *Tencent) Apply(ctx context.Context, ext, key string) (Upload, error) {
	q := vod.NewApplyUploadRequest()
	q.SubAppId = &v.app
	q.MediaType = &ext
	q.MediaName = &key
	q.SourceContext = &key
	r, e := v.client.ApplyUploadWithContext(ctx, q)
	if e != nil {
		return Upload{}, e
	}
	if r.Response == nil || r.Response.TempCertificate == nil {
		return Upload{}, ErrConfiguration
	}
	a := r.Response
	c := a.TempCertificate
	if value(a.StorageBucket) == "" || value(a.StorageRegion) == "" || value(a.MediaStoragePath) == "" || value(a.VodSessionKey) == "" || value(c.SecretId) == "" || value(c.SecretKey) == "" || value(c.Token) == "" || int64(value(c.ExpiredTime)) <= time.Now().Add(time.Minute).Unix() {
		return Upload{}, ErrConfiguration
	}
	return Upload{Bucket: value(a.StorageBucket), Region: value(a.StorageRegion), Key: value(a.MediaStoragePath), SecretID: value(c.SecretId), SecretKey: value(c.SecretKey), Token: value(c.Token), Start: time.Now().Add(-time.Minute).Unix(), Expires: int64(value(c.ExpiredTime)), Session: value(a.VodSessionKey)}, nil
}
func (v *Tencent) Commit(ctx context.Context, session string) (string, error) {
	q := vod.NewCommitUploadRequest()
	q.SubAppId = &v.app
	q.VodSessionKey = &session
	r, e := v.client.CommitUploadWithContext(ctx, q)
	if e != nil {
		return "", e
	}
	if r.Response == nil || value(r.Response.FileId) == "" {
		return "", errors.New("视频提交未完成")
	}
	return *r.Response.FileId, nil
}
func (v *Tencent) info(ctx context.Context, id string) (*vod.MediaInfo, error) {
	q := vod.NewDescribeMediaInfosRequest()
	q.SubAppId = &v.app
	q.FileIds = []*string{&id}
	r, e := v.client.DescribeMediaInfosWithContext(ctx, q)
	if e != nil {
		return nil, e
	}
	if r.Response == nil || len(r.Response.MediaInfoSet) != 1 || r.Response.MediaInfoSet[0] == nil {
		return nil, errors.New("云端视频信息尚未就绪")
	}
	return r.Response.MediaInfoSet[0], nil
}
func (v *Tencent) Process(ctx context.Context, id, key string, expected int64) (string, error) {
	m, e := v.info(ctx, id)
	if e != nil {
		return "", e
	}
	if m.MetaData == nil {
		return "", errors.New("正在读取视频信息")
	}
	if value(m.MetaData.Size) != expected || value(m.MetaData.Size) > v.maxBytes || value(m.MetaData.Duration) > v.maxSeconds || value(m.MetaData.Duration) <= 0 || len(m.MetaData.VideoStreamSet) == 0 {
		return "", ErrLimits
	}
	if m.BasicInfo == nil || m.BasicInfo.SourceInfo == nil || value(m.BasicInfo.SourceInfo.SourceContext) != key {
		return "", errors.New("云端视频归属不匹配")
	}
	// Recover a completed task if a previous response was lost.
	if v.media(m).Ready {
		return "completed", nil
	}
	q := vod.NewProcessMediaRequest()
	q.SubAppId = &v.app
	q.FileId = &id
	q.SessionContext = &key
	q.TasksNotifyMode = ptr("None")
	q.MediaProcessTask = &vod.MediaProcessTaskInput{TranscodeTaskSet: []*vod.TranscodeTaskInput{{Definition: &v.transcode}}, CoverBySnapshotTaskSet: []*vod.CoverBySnapshotTaskInput{{Definition: &v.snapshot, PositionType: ptr("Time"), PositionValue: ptr(float64(0))}}}
	r, e := v.client.ProcessMediaWithContext(ctx, q)
	if e != nil {
		return "", e
	}
	if r.Response == nil || value(r.Response.TaskId) == "" {
		return "", errors.New("视频处理任务未建立")
	}
	return *r.Response.TaskId, nil
}
func (v *Tencent) media(m *vod.MediaInfo) Media {
	out := Media{}
	if m == nil || m.TranscodeInfo == nil || m.BasicInfo == nil {
		return out
	}
	for _, t := range m.TranscodeInfo.TranscodeSet {
		if t == nil || value(t.Definition) != int64(v.transcode) || strings.ToLower(value(t.Container)) != "mp4" || len(t.VideoStreamSet) == 0 {
			continue
		}
		valid := true
		for _, s := range t.VideoStreamSet {
			codec := strings.ToLower(value(s.Codec))
			if codec != "h264" && codec != "avc" && codec != "avc1" {
				valid = false
			}
		}
		for _, s := range t.AudioStreamSet {
			if strings.ToLower(value(s.Codec)) != "aac" {
				valid = false
			}
		}
		if !valid {
			continue
		}
		out.Path = mediaPath(value(t.Url))
		out.Cover = mediaPath(value(m.BasicInfo.CoverUrl))
		out.Duration = value(t.Duration)
		out.Size = value(t.Size)
		out.Ready = out.Path != "" && out.Cover != "" && out.Duration > 0 && out.Duration <= v.maxSeconds
		return out
	}
	return out
}
func (v *Tencent) Inspect(ctx context.Context, id, task string) (Media, error) {
	if task != "completed" {
		q := vod.NewDescribeTaskDetailRequest()
		q.SubAppId = &v.app
		q.TaskId = &task
		r, e := v.client.DescribeTaskDetailWithContext(ctx, q)
		if e != nil {
			return Media{}, e
		}
		if r.Response == nil || value(r.Response.Status) != "FINISH" {
			return Media{}, nil
		}
		p := r.Response.ProcedureTask
		if p == nil || value(p.FileId) != id || value(p.ErrCode) != 0 {
			return Media{Failed: true}, nil
		}
		for _, x := range p.MediaProcessResultSet {
			if x.TranscodeTask != nil && value(x.TranscodeTask.Status) == "FAIL" {
				return Media{Failed: true}, nil
			}
		}
	}
	m, e := v.info(ctx, id)
	if e != nil {
		return Media{}, e
	}
	out := v.media(m)
	if !out.Ready {
		out.Failed = true
	}
	return out, nil
}
func (v *Tencent) Delete(ctx context.Context, id string) error {
	q := vod.NewDeleteMediaRequest()
	q.SubAppId = &v.app
	q.FileId = &id
	_, e := v.client.DeleteMediaWithContext(ctx, q)
	return e
}
func mediaPath(raw string) string {
	u, e := url.Parse(raw)
	if e != nil || u.Host == "" || u.Path == "" {
		return ""
	}
	return u.EscapedPath()
}
func signed(host, key, p string, expiry time.Time, nonce string) (string, error) {
	if !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") || strings.ContainsAny(p, "?#\\\r\n") || path.Clean(p) != p {
		return "", errors.New("播放路径无效")
	}
	t := strconv.FormatInt(expiry.Unix(), 16)
	dir := p[:strings.LastIndex(p, "/")+1]
	sum := md5.Sum([]byte(key + dir + t + nonce))
	return fmt.Sprintf("https://%s%s?t=%s&us=%s&sign=%x", host, p, t, nonce, sum), nil
}
func (v *Tencent) Playback(p, cover string, now time.Time) (Playback, error) {
	expiry := now.Add(5 * time.Minute)
	n := rand.Text()
	u, e := signed(v.host, v.key, p, expiry, n)
	if e != nil {
		return Playback{}, e
	}
	c := ""
	if cover != "" {
		c, e = signed(v.host, v.key, cover, expiry, n)
		if e != nil {
			return Playback{}, e
		}
	}
	return Playback{URL: u, Cover: c, Expires: expiry.Unix()}, nil
}
