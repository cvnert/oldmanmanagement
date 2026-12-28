package httpapi

import (
	"anyi/internal/family"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
)

// Called inside protect's audited transaction. Only the digest survives issuance.
func (s server) invite(w http.ResponseWriter, r *http.Request, resident int, label string, personal bool) {
	ctx := r.Context()
	if _, err := family.Issue(ctx, s.db, s.user.Site, resident); err != nil {
		dbError(w, err)
		return
	}
	code := rand.Text()
	var id int
	err := s.db.QueryRow(ctx, `INSERT INTO community.devices(resident,label,personal,secret,expires)
 SELECT $1,$2,$3,$4,now()+interval '15 minutes'
 WHERE NOT $3 OR NOT EXISTS(SELECT FROM community.devices WHERE resident=$1 AND personal AND expires>now())
 RETURNING id`, resident, label, personal, digest("invite:"+code)).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 409, "已有本人设备或待绑定邀请，请先撤销或更改平安设置")
		return
	}
	if err != nil {
		dbError(w, err)
		return
	}
	send(w, map[string]any{"id": id, "invite": code, "url": s.origin + "/family#invite=" + code, "miniCode": miniCode(ctx, code)})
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
