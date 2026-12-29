package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"log/slog"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"anyi/internal/planning"
	"anyi/internal/postgres"
	"anyi/internal/video"
)

type videoFailure struct {
	status  int
	message string
}

func (e videoFailure) Error() string { return e.message }
func unavailableVideo() error {
	return videoFailure{503, "视频服务尚未配置，请联系管理员"}
}

type videoResident struct {
	ID      int    `json:"id"`
	Name    string `json:"name"`
	Visible bool   `json:"visible"`
}
type videoItem struct {
	ID          int             `json:"id"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	Category    string          `json:"category"`
	Recorded    string          `json:"recorded"`
	State       string          `json:"state"`
	Error       string          `json:"error"`
	Duration    float64         `json:"duration"`
	Cover       string          `json:"cover,omitempty"`
	Residents   []videoResident `json:"residents,omitempty"`
	Retry       bool            `json:"retry"`
}
type videoPage struct {
	Items      []videoItem `json:"items"`
	Next       int         `json:"next"`
	Enabled    bool        `json:"enabled"`
	MaxBytes   int64       `json:"maxBytes"`
	MaxSeconds float64     `json:"maxSeconds"`
}

// A worker may manage a group video only while assigned to every participant.
const videoStaffAccess = `v.site=$1 AND ($2::int=0 OR NOT EXISTS(SELECT FROM community.video_residents vr WHERE vr.video=v.id AND NOT EXISTS(SELECT FROM community.caregivers c WHERE c.site=v.site AND c.account=$2 AND c.enabled AND vr.resident=ANY(c.residents))))`

func listVideos(ctx context.Context, p planning.Scope, media video.Provider, resident, before int) (videoPage, error) {
	result := videoPage{Items: []videoItem{}, Enabled: media != nil}
	if media != nil {
		result.MaxBytes, result.MaxSeconds = media.Limits()
	}
	if before <= 0 {
		before = 2147483647
	}
	family := p.Resident > 0
	if family {
		resident = p.Resident
	}
	var raw json.RawMessage
	err := p.DB.QueryRow(ctx, `SELECT coalesce(json_agg(x ORDER BY x.id DESC),'[]') FROM (
 SELECT v.id,v.title,v.description,v.category,v.recorded::text,v.state,v.duration,v.media_path,v.cover_path,
 CASE WHEN $5 THEN '' ELSE v.error END error,
 (NOT $5 AND v.file_id IS NOT NULL AND v.state='failed') retry,
 CASE WHEN NOT $5 THEN (SELECT json_agg(json_build_object('id',r.id,'name',r.name,'visible',vr.visible) ORDER BY r.id) FROM community.video_residents vr JOIN community.residents r ON r.id=vr.resident WHERE vr.video=v.id) ELSE '[]'::json END residents
 FROM community.videos v WHERE `+videoStaffAccess+` AND v.id<$4 AND v.state<>'deleted'
 AND ($3::int=0 OR EXISTS(SELECT FROM community.video_residents vr WHERE vr.video=v.id AND vr.resident=$3 AND (NOT $5 OR vr.visible)))
 AND (NOT $5 OR v.state='ready') ORDER BY v.id DESC LIMIT 21) x`, p.Site, p.Worker, resident, before, family).Scan(&raw)
	if err != nil {
		return result, err
	}
	var rows []struct {
		videoItem
		MediaPath string `json:"media_path"`
		CoverPath string `json:"cover_path"`
	}
	if err = json.Unmarshal(raw, &rows); err != nil {
		return result, err
	}
	signedCovers := media != nil && len(rows) > 0 && media.Check(ctx) == nil
	for _, v := range rows {
		if signedCovers && v.State == "ready" && v.CoverPath != "" {
			if signed, e := media.Playback(v.MediaPath, v.CoverPath, time.Now()); e == nil {
				v.Cover = signed.Cover
			}
		}
		result.Items = append(result.Items, v.videoItem)
	}
	if len(result.Items) > 20 {
		result.Items = result.Items[:20]
		result.Next = result.Items[19].ID
	}
	return result, nil
}
func (s server) videos(w http.ResponseWriter, r *http.Request) {
	resident, _ := strconv.Atoi(r.URL.Query().Get("resident"))
	before, _ := strconv.Atoi(r.URL.Query().Get("before"))
	out, err := listVideos(r.Context(), s.scope(), s.media, resident, before)
	respondPlan(w, out, err)
}
func (s server) createVideo(w http.ResponseWriter, r *http.Request) {
	if s.media == nil {
		respondPlan(w, nil, unavailableVideo())
		return
	}
	var in struct {
		Title, Description, Category, Recorded, Filename string
		Residents                                        []int
		Size                                             int64
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请检查视频信息")
		return
	}
	in.Title = strings.TrimSpace(in.Title)
	in.Description = strings.TrimSpace(in.Description)
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(in.Filename), "."))
	maxBytes, _ := s.media.Limits()
	_, dateErr := time.Parse("2006-01-02", in.Recorded)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 80 || utf8.RuneCountInString(in.Description) > 500 || dateErr != nil || in.Size <= 0 || in.Size > maxBytes || (ext != "mp4" && ext != "mov" && ext != "m4v" && ext != "webm") {
		fail(w, 400, "请填写标题、拍摄日期和长者，选择符合大小限制的 MP4、MOV、M4V 或 WebM 视频")
		return
	}
	if in.Category == "" {
		in.Category = "八段锦"
	}
	if in.Category != "八段锦" && in.Category != "社区活动" && in.Category != "生活记录" {
		fail(w, 400, "请选择有效分类")
		return
	}
	ctx := r.Context()
	p := s.scope()
	if len(in.Residents) != 1 || in.Residents[0] <= 0 {
		fail(w, 400, "每条视频只能关联一位长者")
		return
	}
	resident := in.Residents[0]
	var ok bool
	if err := s.db.QueryRow(ctx, `SELECT EXISTS(SELECT FROM community.residents r WHERE `+safetyAccess+` AND r.id=$3)`, p.Site, p.Worker, resident).Scan(&ok); err != nil {
		dbError(w, err)
		return
	} else if !ok {
		fail(w, 404, "长者不在可管理范围内")
		return
	}
	// Serialize quota checks per account, including requests arriving concurrently.
	var account int
	if err := s.db.QueryRow(ctx, "SELECT id FROM community.accounts WHERE id=$1 FOR UPDATE", s.user.ID).Scan(&account); err != nil {
		dbError(w, err)
		return
	}
	var pending, count int
	var bytes int64
	err := s.db.QueryRow(ctx, `SELECT count(*) FILTER(WHERE state IN ('uploading','processing')),count(*),coalesce(sum(expected_size),0) FROM community.videos WHERE creator=$1 AND created>now()-interval '1 day'`, account).Scan(&pending, &count, &bytes)
	if err != nil {
		dbError(w, err)
		return
	}
	if pending >= 3 || count >= 100 || bytes+in.Size > 10<<30 {
		fail(w, 429, "当前上传任务或今日上传量已达上限，请稍后重试")
		return
	}
	if err = s.media.Check(ctx); err != nil {
		respondPlan(w, nil, unavailableVideo())
		return
	}
	key := rand.Text()
	upload, err := s.media.Apply(ctx, ext, key, in.Size)
	if err != nil {
		fail(w, 502, "暂时无法创建上传任务，请稍后重试")
		return
	}
	var id int
	err = s.db.QueryRow(ctx, `INSERT INTO community.videos(site,title,description,category,recorded,creator,upload_key,upload_session,upload_expires,expected_size) VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,to_timestamp($9),$10) RETURNING id`, p.Site, in.Title, in.Description, in.Category, in.Recorded, account, key, upload.Session, upload.Expires, in.Size).Scan(&id)
	if err != nil {
		dbError(w, err)
		return
	}
	if _, err = s.db.Exec(ctx, `INSERT INTO community.video_residents(video,resident,site) VALUES($1,$2,$3)`, id, resident, p.Site); err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]any{"id": id, "upload": upload})
}
func (s server) videoChange(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(r.PathValue("id"))
	p := s.scope()
	ctx := r.Context()
	var state string
	var hasFile bool
	err := s.db.QueryRow(ctx, `SELECT state,file_id IS NOT NULL FROM community.videos v WHERE `+videoStaffAccess+` AND v.id=$3 AND v.state<>'deleted' FOR UPDATE`, p.Site, p.Worker, id).Scan(&state, &hasFile)
	if err != nil {
		dbError(w, err)
		return
	}
	switch {
	case r.Method == "DELETE":
		_, err = s.db.Exec(ctx, `UPDATE community.video_residents SET visible=false,confirmed_by=$2,confirmed_at=now() WHERE video=$1`, id, s.user.ID)
		if err == nil {
			_, err = s.db.Exec(ctx, `UPDATE community.videos SET state='deleting',task_id=CASE WHEN state IN ('processing','deleting') THEN task_id ELSE '' END,updated=now(),next_check=now(),error='',attempts=0 WHERE id=$1`, id)
		}
	case strings.HasSuffix(r.URL.Path, "/complete"):
		if state != "uploading" && state != "processing" && state != "ready" {
			fail(w, 409, "上传任务已结束，请重新选择文件上传")
			return
		}
		if state == "uploading" {
			tag, e := s.db.Exec(ctx, `UPDATE community.videos SET upload_complete=true,next_check=now(),updated=now() WHERE id=$1 AND state='uploading' AND upload_expires>now()`, id)
			err = e
			if err == nil && tag.RowsAffected() == 0 {
				fail(w, 409, "上传凭证已过期，请重新上传")
				return
			}
		}
	case strings.HasSuffix(r.URL.Path, "/retry"):
		if s.media == nil {
			respondPlan(w, nil, unavailableVideo())
			return
		}
		if state != "failed" || !hasFile {
			fail(w, 409, "请重新选择文件上传")
			return
		}
		_, err = s.db.Exec(ctx, `UPDATE community.videos SET state='processing',task_id=$2,attempts=0,error='',next_check=now(),updated=now() WHERE id=$1`, id, "retry:"+rand.Text())
	default:
		var in struct {
			Residents []int
			Confirmed bool
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil {
			fail(w, 400, "请检查开放范围")
			return
		}
		if len(in.Residents) > 0 && (state != "ready" || !in.Confirmed) {
			fail(w, 409, "请在视频处理完成后预览，确认出镜授权再开放")
			return
		}
		if len(in.Residents) > 0 {
			if s.media == nil {
				respondPlan(w, nil, unavailableVideo())
				return
			}
			if err = s.media.Check(ctx); err != nil {
				respondPlan(w, nil, unavailableVideo())
				return
			}
			var count int
			err = s.db.QueryRow(ctx, `SELECT count(*) FROM community.video_residents WHERE video=$1 AND resident=ANY($2::int[])`, id, in.Residents).Scan(&count)
			if err != nil {
				dbError(w, err)
				return
			}
			if count != len(in.Residents) {
				fail(w, 400, "只能向此视频关联的长者家属开放")
				return
			}
		}
		if in.Residents == nil {
			in.Residents = []int{}
		}
		_, err = s.db.Exec(ctx, `UPDATE community.video_residents SET visible=resident=ANY($2::int[]),confirmed_by=$3,confirmed_at=now() WHERE video=$1`, id, in.Residents, s.user.ID)
	}
	respondPlan(w, map[string]int{"id": id}, err)
}
func playVideo(ctx context.Context, p planning.Scope, media video.Provider, id int) (video.Playback, error) {
	var file, cover string
	err := p.DB.QueryRow(ctx, `SELECT media_path,cover_path FROM community.videos v WHERE `+videoStaffAccess+` AND v.id=$3 AND state='ready' AND ($4::int=0 OR EXISTS(SELECT FROM community.video_residents WHERE video=v.id AND resident=$4 AND visible))`, p.Site, p.Worker, id, p.Resident).Scan(&file, &cover)
	if err != nil {
		return video.Playback{}, err
	}
	if media == nil {
		return video.Playback{}, unavailableVideo()
	}
	if err = media.Check(ctx); err != nil {
		return video.Playback{}, unavailableVideo()
	}
	out, err := media.Playback(file, cover, time.Now())
	if err != nil {
		return out, videoFailure{503, "暂时无法播放，请稍后重试"}
	}
	if h, ok := media.(interface {
		HLS(context.Context, string, time.Time) (string, error)
	}); ok {
		sub, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		if link, e := h.HLS(sub, file, time.Now()); e == nil {
			out.HLS = link
		}
	}
	return out, nil
}
func (s server) videoPlayback(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(r.PathValue("id"))
	out, err := playVideo(r.Context(), s.scope(), s.media, id)
	respondPlan(w, out, err)
}

// RunVideos serializes individual state transitions with row locks. Multiple
// instances can run it without publishing or resurrecting deleted videos.
func RunVideos(ctx context.Context, db postgres.DB, media video.Provider) {
	if media == nil {
		return
	}
	if h, ok := media.(hlsPackager); ok && h.HLSEnabled() {
		go runPackaging(ctx, db, h)
	}
	timer := time.NewTicker(5 * time.Second)
	defer timer.Stop()
	for {
		for range 10 {
			if ctx.Err() != nil {
				return
			}
			job, cancel := context.WithTimeout(ctx, 15*time.Second)
			worked, err := tickVideo(job, db, media)
			cancel()
			if err != nil || !worked {
				break
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
	}
}
func tickVideo(ctx context.Context, db postgres.DB, media video.Provider) (bool, error) {
	tx, err := db.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	var id, attempts int
	var expected int64
	var state, session, file, task, key string
	var complete, expired bool
	err = tx.QueryRow(ctx, `SELECT id,state,upload_session,coalesce(file_id,''),task_id,upload_key,upload_complete,coalesce(upload_expires<now(),false),attempts,expected_size FROM community.videos WHERE state IN ('uploading','processing','deleting') AND next_check<=now() ORDER BY next_check,id FOR UPDATE SKIP LOCKED LIMIT 1`).Scan(&id, &state, &session, &file, &task, &key, &complete, &expired, &attempts, &expected)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	next, errorText := state, ""
	mediaResult := video.Media{}
	var cloudErr error
	if state == "deleting" {
		if file == "" && session != "" {
			file, cloudErr = media.Commit(ctx, session)
		}
		if cloudErr == nil {
			if file != "" {
				if strings.HasPrefix(task, "retry:") {
					task = ""
				}
				cloudErr = media.Delete(ctx, file, task)
			}
			if cloudErr == nil {
				next = "deleted"
			}
		}
		// Failed/incomplete cloud uploads remain visible to staff for cleanup.
	} else if state == "uploading" {
		if complete {
			file, cloudErr = media.Commit(ctx, session)
			if cloudErr == nil {
				next = "processing"
			}
		} else if expired {
			next = "failed"
			errorText = "上传已超时，请重新选择文件上传"
		}
	} else if task == "" || strings.HasPrefix(task, "retry:") {
		sessionID := key
		if task != "" {
			sessionID = strings.TrimPrefix(task, "retry:")
		}
		var submitted string
		submitted, cloudErr = media.Process(ctx, file, key, expected, sessionID)
		if cloudErr == nil {
			task = submitted
		}
	} else {
		mediaResult, cloudErr = media.Inspect(ctx, file, task)
		if mediaResult.Failed {
			next = "failed"
			errorText = "视频处理失败，请重试或重新上传"
		} else if mediaResult.Ready {
			next = "ready"
		}
	}
	if cloudErr != nil {
		attempts++
		errorText = "云端处理暂未完成，正在重试"
		if errors.Is(cloudErr, video.ErrLimits) {
			next = "failed"
			errorText = "视频超过大小或时长限制，请剪辑后重新上传"
		} else if attempts >= 5 && state != "deleting" {
			next = "failed"
			errorText = "视频处理失败，请重试或重新上传"
		}
		if state == "deleting" {
			errorText = "已停止共享，云端文件清理中"
		}
	} else {
		attempts = 0
	}
	delay := 10
	if cloudErr != nil {
		delay = 60
	}
	if state == "deleting" && attempts >= 5 {
		delay = 3600
	}
	_, err = tx.Exec(ctx, `UPDATE community.videos SET state=$2,file_id=nullif($3,''),task_id=$4,attempts=$5,error=$6,next_check=now()+$7*interval '1 second',updated=now(),media_path=CASE WHEN $2='ready' THEN $8 ELSE media_path END,cover_path=CASE WHEN $2='ready' THEN $9 ELSE cover_path END,duration=CASE WHEN $2='ready' THEN $10 ELSE duration END,size_bytes=CASE WHEN $2='ready' THEN $11 ELSE size_bytes END,upload_session=CASE WHEN $2='deleted' THEN '' ELSE upload_session END WHERE id=$1`, id, next, file, task, attempts, errorText, delay, mediaResult.Path, mediaResult.Cover, mediaResult.Duration, mediaResult.Size)
	if err != nil {
		return true, err
	}
	return true, tx.Commit(ctx)
}

// Ready rows use next_check as a lease while packaging. No transaction or
// resident row lock is held over downloads, ffmpeg, or segment uploads.
type hlsPackager interface {
	HLSEnabled() bool
	PackageHLS(context.Context, string, int64) error
	DeleteHLS(context.Context, string) error
}

func runPackaging(ctx context.Context, db postgres.DB, h hlsPackager) {
	for ctx.Err() == nil {
		var id int
		var size int64
		var path string
		err := db.QueryRow(ctx, `UPDATE community.videos SET next_check=now()+interval '25 minutes'
 WHERE id=(SELECT id FROM community.videos WHERE state='ready' AND media_path LIKE 'videos/%/play.mp4' AND next_check<=now()
 ORDER BY next_check,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,media_path,size_bytes`).Scan(&id, &path, &size)
		if err != nil {
			select {
			case <-ctx.Done():
				return
			case <-time.After(10 * time.Second):
				continue
			}
		}
		job, cancel := context.WithTimeout(ctx, 20*time.Minute)
		err = h.PackageHLS(job, path, size)
		cancel()
		if err != nil {
			slog.Warn("HLS packaging failed; keeping MP4", "video", id, "reason", err.Error())
		}
		tag, e := db.Exec(ctx, `UPDATE community.videos SET next_check=CASE WHEN $2 THEN 'infinity'::timestamptz ELSE now()+interval '1 hour' END WHERE id=$1 AND state='ready'`, id, err == nil)
		if e == nil && tag.RowsAffected() == 0 {
			// A concurrent delete may have completed before the last segment landed.
			clean, stop := context.WithTimeout(ctx, 30*time.Second)
			if h.DeleteHLS(clean, path) != nil {
				slog.Warn("HLS cleanup failed", "video", id)
			}
			stop()
		}
	}
}
