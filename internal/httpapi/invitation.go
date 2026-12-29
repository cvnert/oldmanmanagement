package httpapi

import (
	"anyi/internal/family"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
)

// A stable deployment key allows authorized staff to redisplay a pending
// invitation without storing a bearer credential in the device table.
var invitationKey = func() []byte {
	if k := os.Getenv("INVITATION_KEY"); len(k) >= 32 {
		return []byte(k)
	}
	return []byte(rand.Text() + rand.Text())
}()

func invitationCode(resident, id int, expires time.Time) string {
	mac := hmac.New(sha256.New, invitationKey)
	fmt.Fprintf(mac, "family-invite:v1:%d:%d:%d", resident, id, expires.UnixMicro())
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(mac.Sum(nil)[:16])
}

func (s server) viewInvitation(w http.ResponseWriter, r *http.Request, resident, id int) {
	var expires time.Time
	var secret []byte
	var label string
	err := s.db.QueryRow(r.Context(), `SELECT d.expires,d.secret,d.label FROM community.devices d
 JOIN community.residents p ON p.id=d.resident
 WHERE p.site=$1 AND p.id=$2 AND p.token IS NOT NULL AND d.id=$3 AND NOT d.paired AND d.expires>now()`, s.user.Site, resident, id).Scan(&expires, &secret, &label)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 410, "邀请已使用、已撤销或已过期")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	code := invitationCode(resident, id, expires)
	if !hmac.Equal(secret, digest("invite:"+code)) {
		fail(w, 409, "旧邀请无法查看原码，请撤销后重新邀请")
		return
	}
	s.sendInvitation(w, r, id, label, code, expires)
}

func (s server) sendInvitation(w http.ResponseWriter, r *http.Request, id int, label, code string, expires time.Time) {
	image := miniCode(r.Context(), code)
	remaining := time.Until(expires).Milliseconds()
	if remaining <= 0 {
		fail(w, 410, "邀请已过期")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	send(w, map[string]any{"id": id, "label": label, "invite": code, "url": s.origin + "/family#invite=" + code, "miniCode": image, "remainingMs": remaining})
}

// Called inside protect's audited transaction. Only the digest survives issuance.
func (s server) invite(w http.ResponseWriter, r *http.Request, resident int, label string, personal bool) {
	ctx := r.Context()
	if _, err := family.Issue(ctx, s.db, s.user.Site, resident); err != nil {
		dbError(w, err)
		return
	}
	var expires time.Time
	var id int
	err := s.db.QueryRow(ctx, `INSERT INTO community.devices(resident,label,personal,secret,expires)
 SELECT $1,$2,$3,$4,now()+interval '15 minutes'
 WHERE NOT $3 OR NOT EXISTS(SELECT FROM community.devices WHERE resident=$1 AND personal AND expires>now())
 RETURNING id,expires`, resident, label, personal, digest(rand.Text())).Scan(&id, &expires)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 409, "已有本人设备或待绑定邀请，请先撤销或更改平安设置")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	code := invitationCode(resident, id, expires)
	if _, err = s.db.Exec(ctx, `UPDATE community.devices SET secret=$1 WHERE id=$2 AND resident=$3`, digest("invite:"+code), id, resident); err != nil {
		dbError(w, err)
		return
	}
	s.sendInvitation(w, r, id, label, code, expires)
}

// A standard web QR remains available when WeChat credentials are not configured.
func miniCode(ctx context.Context, code string) string {
	app, secret := os.Getenv("WX_APP_ID"), os.Getenv("WX_APP_SECRET")
	if app == "" || secret == "" {
		return ""
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	auth, err := wxCall(ctx, "cgi-bin/stable_token", map[string]string{"grant_type": "client_credential", "appid": app, "secret": secret})
	if err != nil || auth.Token == "" {
		return ""
	}
	body, _ := json.Marshal(map[string]any{"scene": code, "page": "pages/bind/index", "width": 430})
	req, err := http.NewRequestWithContext(ctx, "POST", "https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token="+url.QueryEscape(auth.Token), bytes.NewReader(body))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil || res.StatusCode != 200 || len(data) >= 1<<20 {
		return ""
	}
	mime := http.DetectContentType(data)
	if mime != "image/jpeg" && mime != "image/png" {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func (s server) redeem(w http.ResponseWriter, r *http.Request, invite string) {
	var token string
	var resident int
	if len(invite) != 26 {
		fail(w, 400, "邀请格式不正确")
		return
	}
	secret := rand.Text()
	err := s.db.QueryRow(r.Context(), `UPDATE community.devices d SET paired=true,secret=$1,expires=now()+interval '180 days'
 FROM community.residents p WHERE p.id=d.resident AND p.token IS NOT NULL AND NOT d.paired
 AND d.secret=$2 AND d.expires>now() RETURNING p.token,p.id`, digest(secret), digest("invite:"+invite)).Scan(&token, &resident)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 410, "邀请已使用、已撤销或已过期，请联系工作人员重新邀请")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	s.deviceCookie(w, resident, secret)
	send(w, map[string]string{"token": token})
}
