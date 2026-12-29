package video

import (
	"context"
	"strings"

	mps "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/mps/v20190612"
	cos "github.com/tencentyun/cos-go-sdk-v5"
)

func (v *Tencent) input(path string) *mps.MediaInputInfo {
	return &mps.MediaInputInfo{Type: ptr("COS"), CosInputInfo: &mps.CosInputInfo{Bucket: &v.bucket, Region: &v.region, Object: ptr("/" + path)}}
}
func (v *Tencent) metadata(ctx context.Context, path string) (*mps.MediaMetaData, error) {
	q := mps.NewDescribeMediaMetaDataRequest()
	q.InputInfo = v.input(path)
	r, e := v.mps.DescribeMediaMetaDataWithContext(ctx, q)
	if e != nil {
		return nil, e
	}
	if r.Response == nil || r.Response.MetaData == nil {
		return nil, ErrConfiguration
	}
	return r.Response.MetaData, nil
}
func (v *Tencent) valid(m *mps.MediaMetaData) bool {
	if m == nil || value(m.Size) <= 0 || value(m.Duration) <= 0 || len(m.VideoStreamSet) != 1 || m.VideoStreamSet[0] == nil {
		return false
	}
	return max(value(m.Duration), value(m.AudioDuration), value(m.VideoDuration), value(m.VideoStreamSet[0].Duration)) <= v.maxSeconds
}
func compatible(m *mps.MediaMetaData) bool {
	// MPS may report the full FFmpeg demuxer name for an MP4 object.
	container := strings.ToLower(strings.TrimSpace(value(m.Container)))
	if (container != "mp4" && container != "mov,mp4,m4a,3gp,3g2,mj2") || value(m.Rotate) != 0 || len(m.VideoStreamSet) != 1 || len(m.AudioStreamSet) > 1 {
		return false
	}
	for _, a := range m.AudioStreamSet {
		if a == nil || !strings.EqualFold(value(a.Codec), "aac") {
			return false
		}
	}
	s := m.VideoStreamSet[0]
	if s == nil || !strings.EqualFold(value(s.Codec), "h264") {
		return false
	}
	w, h := value(s.Width), value(s.Height)
	hdr := strings.ToLower(value(s.HdrType))
	return min(w, h) > 0 && min(w, h) <= 720 && max(w, h) <= 1280 && value(s.Fps) > 0 && value(s.Fps) <= 30 && (hdr == "" || hdr == "sdr" || hdr == "none")
}

// Freeze a server-only copy before probing. A still-valid upload ticket cannot
// replace the input after inspection or write to any published object.
func (v *Tencent) freeze(ctx context.Context, name string, expected int64) error {
	target := "staging/" + name
	r, e := v.store.Object.Head(ctx, target, nil)
	if e == nil {
		if r.ContentLength != expected {
			return ErrLimits
		}
		return nil
	}
	if !cos.IsNotFoundError(e) {
		return e
	}
	from := "incoming/" + name
	r, e = v.store.Object.Head(ctx, from, nil)
	if e != nil {
		return e
	}
	if r.ContentLength != expected || r.Header.Get("ETag") == "" {
		return ErrLimits
	}
	return v.copy(ctx, from, target, r.Header.Get("ETag"), "application/octet-stream")
}
func (v *Tencent) Process(ctx context.Context, name, key string, expected int64, session string) (string, error) {
	if !sourceName.MatchString(name) || !strings.HasPrefix(name, key+".") || expected <= 0 || expected > v.maxBytes {
		return "", ErrLimits
	}
	if e := v.Check(ctx); e != nil {
		return "", e
	}
	if e := v.freeze(ctx, name, expected); e != nil {
		return "", e
	}
	source := "staging/" + name
	meta, e := v.metadata(ctx, source)
	if e != nil {
		return "", e
	}
	if !v.valid(meta) || value(meta.Size) != expected {
		return "", ErrLimits
	}
	dir := "videos/" + key + "/"
	jobs := &mps.MediaProcessTaskInput{SnapshotByTimeOffsetTaskSet: []*mps.SnapshotByTimeOffsetTaskInput{{Definition: &v.snapshot, TimeOffsetSet: []*float64{ptr(0.0)}, OutputObjectPath: ptr("/" + dir + "cover.{format}")}}}
	if strings.HasSuffix(name, ".mp4") && compatible(meta) && float64(expected)*8 <= 3_000_000*value(meta.Duration) {
		if e = v.copy(ctx, source, dir+"play.mp4", "", "video/mp4"); e != nil {
			return "", e
		}
	} else {
		jobs.TranscodeTaskSet = []*mps.TranscodeTaskInput{{Definition: &v.transcode, OutputObjectPath: ptr("/" + dir + "play.{format}")}}
	}
	q := mps.NewProcessMediaRequest()
	q.InputInfo = v.input(source)
	q.OutputStorage = &mps.TaskOutputStorage{Type: ptr("COS"), CosOutputStorage: &mps.CosOutputStorage{Bucket: &v.bucket, Region: &v.region}}
	q.MediaProcessTask = jobs
	q.SessionId = &session
	r, e := v.mps.ProcessMediaWithContext(ctx, q)
	if e != nil {
		return "", e
	}
	if r.Response == nil || value(r.Response.TaskId) == "" {
		return "", ErrConfiguration
	}
	return *r.Response.TaskId, nil
}
func (v *Tencent) finished(ctx context.Context, name, task string) (bool, bool, error) {
	q := mps.NewDescribeTaskDetailRequest()
	q.TaskId = &task
	r, e := v.mps.DescribeTaskDetailWithContext(ctx, q)
	if e != nil {
		return false, false, e
	}
	if r.Response == nil {
		return false, false, ErrConfiguration
	}
	switch value(r.Response.Status) {
	case "WAITING", "PROCESSING":
		return false, false, nil
	case "FINISH":
	default:
		return false, false, ErrConfiguration
	}
	w := r.Response.WorkflowTask
	if w == nil || value(w.ErrCode) != 0 || w.InputInfo == nil || w.InputInfo.CosInputInfo == nil {
		return true, false, nil
	}
	input := w.InputInfo.CosInputInfo
	if value(input.Bucket) != v.bucket || value(input.Region) != v.region || strings.TrimPrefix(value(input.Object), "/") != "staging/"+name {
		return true, false, nil
	}
	snapshot := false
	for _, job := range w.MediaProcessResultSet {
		if job == nil {
			return true, false, nil
		}
		if s := job.SnapshotByTimeOffsetTask; s != nil {
			snapshot = value(s.Status) == "SUCCESS"
		}
		if t := job.TranscodeTask; t != nil && value(t.Status) != "SUCCESS" {
			return true, false, nil
		}
	}
	return true, snapshot, nil
}
func (v *Tencent) Inspect(ctx context.Context, name, task string) (Media, error) {
	if !sourceName.MatchString(name) {
		return Media{}, ErrConfiguration
	}
	done, ok, e := v.finished(ctx, name, task)
	if e != nil || !done {
		return Media{}, e
	}
	if !ok {
		return Media{Failed: true}, nil
	}
	dir := "videos/" + strings.Split(name, ".")[0] + "/"
	p, cover := dir+"play.mp4", dir+"cover.jpg"
	meta, e := v.metadata(ctx, p)
	if e != nil {
		return Media{}, e
	}
	if !v.valid(meta) || !compatible(meta) {
		return Media{Failed: true}, nil
	}
	r, e := v.store.Object.Head(ctx, cover, nil)
	if e != nil {
		return Media{}, e
	}
	if r.ContentLength <= 0 {
		return Media{Failed: true}, nil
	}
	return Media{Ready: true, Path: p, Cover: cover, Duration: *meta.Duration, Size: *meta.Size}, nil
}
