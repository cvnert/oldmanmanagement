package httpapi

import (
	"anyi/internal/planning"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"anyi/internal/family"
)

func (s server) share(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.Atoi(r.PathValue("id"))
	if r.Method == "DELETE" {
		found, err := family.Revoke(r.Context(), s.db, s.user.Site, id)
		if err == nil && !found {
			fail(w, 404, "未找到档案")
			return
		}
		if err != nil {
			dbError(w, err)
			return
		}
		send(w, map[string]bool{"ok": true})
		return
	}
	if r.Method == http.MethodPost {
		if _, err := family.Issue(r.Context(), s.db, s.user.Site, id); err != nil {
			dbError(w, err)
			return
		}
	}
	var name, token string
	var devices json.RawMessage
	err := s.db.QueryRow(r.Context(), `SELECT p.name, coalesce(p.token,''),
		coalesce((SELECT json_agg(json_build_object('id',id,'label',label,'paired',paired) ORDER BY id)
		FROM community.devices WHERE resident=p.id AND expires>now()),'[]')
		FROM community.residents p WHERE p.id=$1 AND p.site=$2`, id, s.user.Site).Scan(&name, &token, &devices)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "未找到档案")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	url := ""
	if token != "" {
		url = s.origin + "/family#" + token
	}
	send(w, map[string]any{"name": name, "invitations": true, "devices": devices, "url": url, "localOnly": s.localOnly})
}

func (s server) devices(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Resident, ID, ViewInvitation int
		Invite, Personal             bool
		Label                        string
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请检查设备信息")
		return
	}
	ctx := r.Context()
	if in.ViewInvitation > 0 {
		s.viewInvitation(w, r, in.Resident, in.ViewInvitation)
		return
	}
	if in.ID > 0 {
		_, err := s.db.Exec(ctx, `DELETE FROM community.devices d USING community.residents p
 WHERE p.id=d.resident AND p.site=$1 AND d.id=$2 AND p.id=$3`, s.user.Site, in.ID, in.Resident)
		respondPlan(w, true, err)
		return
	}
	in.Label = strings.TrimSpace(in.Label)
	if in.Label == "" {
		fail(w, 400, "请填写使用人")
		return
	}
	if in.Invite {
		s.invite(w, r, in.Resident, in.Label, in.Personal)
		return
	}
	code := rand.Text()[:12]
	var id int
	err := s.db.QueryRow(ctx, `INSERT INTO community.devices(resident,label,secret,expires)
 SELECT id,$3,$4,now()+interval '15 minutes' FROM community.residents WHERE id=$1 AND site=$2 AND token IS NOT NULL RETURNING id`, in.Resident, s.user.Site, in.Label, digest(code)).Scan(&id)
	respondPlan(w, map[string]any{"code": code, "id": id}, err)
}

func (s server) family(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token, Code, Mode, Invite string
		Command                   planning.Command
		Safety                    safetyInput
		VideoID, Before           int
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		fail(w, 400, "请重新扫码")
		return
	}
	if in.Mode == "redeem" {
		s.redeem(w, r, in.Invite)
		return
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		dbError(w, err)
		return
	}
	defer tx.Rollback(ctx)
	p := planning.Scope{DB: tx}
	err = tx.QueryRow(ctx, "SELECT id,site FROM community.residents WHERE token=$1 FOR SHARE", in.Token).Scan(&p.Resident, &p.Site)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "此二维码已失效，请联系社区重新获取。")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	key := fmt.Sprintf("anyi_device_%d", p.Resident)
	var device int
	if in.Code != "" {
		secret := rand.Text()
		err = tx.QueryRow(ctx, `UPDATE community.devices SET paired=true,secret=$1,expires=now()+interval '180 days'
 WHERE resident=$2 AND NOT paired AND secret=$3 AND expires>now() RETURNING id,label`, digest(secret), p.Resident, digest(strings.ToUpper(strings.TrimSpace(in.Code)))).Scan(&device, &p.Actor)
		if err == nil {
			if err = tx.Commit(ctx); err != nil {
				dbError(w, err)
				return
			}
			s.deviceCookie(w, p.Resident, secret)
			send(w, true)
			return
		}
	} else {
		cookie, e := r.Cookie(key)
		if e != nil {
			fail(w, 401, "请先验证设备")
			return
		}
		err = tx.QueryRow(ctx, `SELECT id,label FROM community.devices WHERE resident=$1 AND paired AND secret=$2 AND expires>now() FOR SHARE`, p.Resident, digest(cookie.Value)).Scan(&device, &p.Actor)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 401, "授权无效或已过期，请联系工作人员")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	p.Owner = fmt.Sprintf("device:%d", device)
	var result any
	switch in.Mode {
	case "videos":
		result, err = listVideos(ctx, p, s.media, p.Resident, in.Before)
	case "videoPlayback":
		result, err = playVideo(ctx, p, s.media, in.VideoID)
	case "subscribeSafety":
		err = subscribeSafety(ctx, tx, device, in.Safety.LoginCode)
		result = true
	case "safety":
		result, err = safetyList(ctx, p, device)
	case "checkin":
		err = safetyChange(ctx, p, in.Safety, device)
		result = true
	case "logout":
		_, err = tx.Exec(ctx, "DELETE FROM community.devices WHERE id=$1 AND resident=$2", device, p.Resident)
		result = true
	case "board":
		result, err = p.Board(ctx)
	case "available":
		result, err = p.Available(ctx, in.Command)
	case "change":
		result, err = p.Apply(ctx, in.Command)
	default:
		result, err = family.View(ctx, tx, in.Token)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err == nil && in.Mode == "logout" {
		http.SetCookie(w, &http.Cookie{Name: key, Value: "", Path: "/api/family", MaxAge: -1, Secure: strings.HasPrefix(s.origin, "https://"), HttpOnly: true, SameSite: http.SameSiteStrictMode})
	}
	respondPlan(w, result, err)
}

func (s server) deviceCookie(w http.ResponseWriter, resident int, secret string) {
	key := fmt.Sprintf("anyi_device_%d", resident)
	http.SetCookie(w, &http.Cookie{Name: key, Value: secret, Path: "/api/family", MaxAge: 180 * 86400, Secure: strings.HasPrefix(s.origin, "https://"), HttpOnly: true, SameSite: http.SameSiteStrictMode})
}
