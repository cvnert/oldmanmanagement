package video

import (
	"bytes"
	"context"
	"crypto/md5"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	cos "github.com/tencentyun/cos-go-sdk-v5"
	"golang.org/x/sync/errgroup"
)

var segmentPattern = regexp.MustCompile(`^seg[0-9]{5}\.ts$`)

const m3u8 = "application/vnd.apple.mpegurl"

func (v *Tencent) CDNHost() string  { return v.cdnHost }
func (v *Tencent) HLSEnabled() bool { return v.ffmpeg != "" }

// COS errors may contain a signed URL or a copy of the request. Only retain
// diagnostic fields that are safe for the packaging worker to log.
func uploadError(resp *cos.Response, err error) error {
	status := 0
	code, requestID := "", ""
	if resp != nil && resp.Response != nil {
		status = resp.StatusCode
		requestID = resp.Header.Get("X-Cos-Request-Id")
	}
	var ce *cos.ErrorResponse
	if errors.As(err, &ce) {
		code = ce.Code
		if ce.RequestID != "" {
			requestID = ce.RequestID
		}
	}
	var ne net.Error
	return fmt.Errorf("COS PUT type=%T status=%d code=%q request_id=%q timeout=%t", err, status, code, requestID, errors.As(err, &ne) && ne.Timeout())
}

func putHLS(ctx context.Context, client *cos.Client, key, mime string, body io.Reader) error {
	r, e := client.Object.Put(ctx, key, body, &cos.ObjectPutOptions{ObjectPutHeaderOptions: &cos.ObjectPutHeaderOptions{ContentType: mime, CacheControl: "private, no-store"}})
	if e != nil {
		return uploadError(r, e)
	}
	return nil
}

// Remux only the checked MP4. Do not pass cloud credentials or network URLs to ffmpeg.
func (v *Tencent) PackageHLS(ctx context.Context, path string, size int64) error {
	if !playbackName.MatchString(path) || size <= 0 || size > v.maxBytes || !v.HLSEnabled() {
		return ErrConfiguration
	}
	if e := v.Check(ctx); e != nil {
		return e
	}
	dir, e := os.MkdirTemp("", "anyi-hls-*")
	if e != nil {
		return e
	}
	defer os.RemoveAll(dir)
	client := v.cosClient(0)
	r, e := client.Object.Get(ctx, path, nil)
	if e != nil {
		return fmt.Errorf("source read failed")
	}
	defer r.Body.Close()
	if r.ContentLength != size {
		return ErrLimits
	}
	f, e := os.Create(filepath.Join(dir, "source.mp4"))
	if e != nil {
		return e
	}
	n, e := io.Copy(f, io.LimitReader(r.Body, size+1))
	ce := f.Close()
	if e != nil || ce != nil || n != size {
		return fmt.Errorf("source incomplete")
	}
	cmd := exec.CommandContext(ctx, v.ffmpeg, "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-f", "mov", "-i", "source.mp4", "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-c", "copy", "-f", "hls", "-hls_time", "5", "-hls_playlist_type", "vod", "-hls_segment_filename", "seg%05d.ts", "index.m3u8")
	cmd.Dir = dir
	cmd.Env = []string{"PATH=/usr/bin:/bin"}
	if e = cmd.Run(); e != nil {
		return fmt.Errorf("remux: %w", e)
	}
	index, e := os.ReadFile(filepath.Join(dir, "index.m3u8"))
	if e != nil {
		return e
	}
	names, e := segments(string(index))
	if e != nil {
		return e
	}
	return v.publishHLS(ctx, path, dir, index, names)
}

func (v *Tencent) publishHLS(ctx context.Context, path, dir string, index []byte, names []string) (err error) {
	prefix := strings.TrimSuffix(path, "play.mp4") + "hls/"
	// A previous lease may have published before the worker could mark it done.
	if _, e := v.store.Object.Head(ctx, prefix+"index.m3u8", nil); e == nil {
		return nil
	} else if !cos.IsNotFoundError(e) {
		return fmt.Errorf("index check failed")
	}
	defer func() {
		if err != nil {
			clean, stop := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
			defer stop()
			if v.DeleteHLS(clean, path) != nil {
				err = fmt.Errorf("%w; partial cleanup failed", err)
			}
		}
	}()
	// Background uploads share a narrow uplink. Keep the short timeout for
	// interactive requests and allow large keyframe intervals more time here.
	client := v.cosClient(90 * time.Second)
	group, sub := errgroup.WithContext(ctx)
	group.SetLimit(2)
	for _, name := range names {
		if sub.Err() != nil {
			break
		}
		group.Go(func() error {
			file, e := os.Open(filepath.Join(dir, name))
			if e != nil {
				return e
			}
			defer file.Close()
			if e = putHLS(sub, client, prefix+name, "video/mp2t", file); e != nil {
				return fmt.Errorf("segment %s: %w", name, e)
			}
			return nil
		})
	}
	if err = group.Wait(); err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	// Publish the index last, so partial jobs never become playable.
	if err = putHLS(ctx, client, prefix+"index.m3u8", m3u8, bytes.NewReader(index)); err != nil {
		return fmt.Errorf("index: %w", err)
	}
	return nil
}

func segments(index string) ([]string, error) {
	if !strings.HasPrefix(index, "#EXTM3U\n") || !strings.HasSuffix(strings.TrimSpace(index), "#EXT-X-ENDLIST") {
		return nil, ErrConfiguration
	}
	var names []string
	for _, line := range strings.Split(index, "\n") {
		if strings.Contains(strings.ToUpper(line), "URI=") {
			return nil, ErrConfiguration
		}
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if !segmentPattern.MatchString(line) || line != fmt.Sprintf("seg%05d.ts", len(names)) || len(names) >= 1000 {
			return nil, ErrConfiguration
		}
		names = append(names, line)
	}
	if len(names) == 0 {
		return nil, ErrConfiguration
	}
	return names, nil
}

func (v *Tencent) segmentURL(ctx context.Context, path string, now time.Time) (string, error) {
	u, e := v.delivery.Object.GetPresignedURL(ctx, http.MethodGet, path, v.id, v.secret, 5*time.Minute, nil, true)
	if e != nil {
		return "", e
	}
	if v.cdnHost != "" {
		// Tencent CDN Type D validates the path before cache lookup. COS also
		// requires its own short-lived signature on a cache miss. "sign" is
		// reserved by COS for legacy authentication.
		t := strconv.FormatInt(now.Unix(), 10)
		sign := md5.Sum([]byte(v.cdnKey + u.EscapedPath() + t))
		u.Host = v.cdnHost
		u.RawQuery += fmt.Sprintf("&cdnsign=%x&t=%s", sign, t)
	}
	return u.String(), nil
}

// Called only after staff or family access was checked. Never sign at list time.
func (v *Tencent) HLS(ctx context.Context, path string, now time.Time) (string, error) {
	if !v.HLSEnabled() || !playbackName.MatchString(path) {
		return "", nil
	}
	prefix := strings.TrimSuffix(path, "play.mp4") + "hls/"
	r, e := v.store.Object.Get(ctx, prefix+"index.m3u8", nil)
	if e != nil {
		return "", e
	}
	defer r.Body.Close()
	b, e := io.ReadAll(io.LimitReader(r.Body, 128<<10))
	if e != nil {
		return "", e
	}
	index := string(b)
	if _, e = segments(index); e != nil {
		return "", e
	}
	lines := strings.Split(index, "\n")
	for i, line := range lines {
		if segmentPattern.MatchString(line) {
			lines[i], e = v.segmentURL(ctx, prefix+line, now)
			if e != nil {
				return "", e
			}
		}
	}
	// Rotate slots to bound storage, keeping concurrent playbacks independent of overwrites.
	key := fmt.Sprintf("%sview-%d.m3u8", prefix, now.Unix()/60%7)
	if e = putHLS(ctx, v.store, key, m3u8, strings.NewReader(strings.Join(lines, "\n"))); e != nil {
		return "", e
	}
	u, e := v.delivery.Object.GetPresignedURL(ctx, http.MethodGet, key, v.id, v.secret, 5*time.Minute, nil, true)
	if e != nil {
		return "", e
	}
	return u.String(), nil
}

func (v *Tencent) DeleteHLS(ctx context.Context, path string) error {
	if !playbackName.MatchString(path) {
		return ErrConfiguration
	}
	prefix := strings.TrimSuffix(path, "play.mp4") + "hls/"
	for {
		res, _, e := v.store.Bucket.Get(ctx, &cos.BucketGetOptions{Prefix: prefix, MaxKeys: 500})
		if e != nil {
			return e
		}
		if len(res.Contents) == 0 {
			return nil
		}
		opt := &cos.ObjectDeleteMultiOptions{Quiet: true}
		for _, obj := range res.Contents {
			if !strings.HasPrefix(obj.Key, prefix) {
				return ErrConfiguration
			}
			opt.Objects = append(opt.Objects, cos.Object{Key: obj.Key})
		}
		result, _, e := v.store.Object.DeleteMulti(ctx, opt)
		if e != nil {
			return e
		}
		if len(result.Errors) > 0 {
			return ErrConfiguration
		}
		if !res.IsTruncated {
			return nil
		}
	}
}
