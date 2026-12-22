package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"os"
	"time"

	"anyi/internal/planning"
	"anyi/internal/postgres"
	"github.com/jackc/pgx/v5"
)

type wxResponse struct {
	Code   int    `json:"errcode"`
	OpenID string `json:"openid"`
	Token  string `json:"access_token"`
}

func wxCall(ctx context.Context, path string, body any) (wxResponse, error) {
	var out wxResponse
	method := "GET"
	var data []byte
	if body != nil {
		method = "POST"
		data, _ = json.Marshal(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, "https://api.weixin.qq.com/"+path, bytes.NewReader(data))
	if err != nil {
		return out, errors.New("微信请求配置错误")
	}
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 6 * time.Second}
	res, err := client.Do(req)
	if err != nil {
		return out, errors.New("微信连接失败")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&out) != nil || out.Code != 0 {
		return out, errors.New("微信请求失败")
	}
	return out, nil
}

func wxEnabled() bool {
	return os.Getenv("WX_APP_ID") != "" && os.Getenv("WX_APP_SECRET") != "" && os.Getenv("WX_SAFETY_TEMPLATE") != "" && os.Getenv("WX_SAFETY_FIELD") != ""
}
func subscribeSafety(ctx context.Context, db postgres.DB, device int, code string) error {
	if !wxEnabled() || code == "" {
		return planning.Invalid
	}
	query := url.Values{"appid": {os.Getenv("WX_APP_ID")}, "secret": {os.Getenv("WX_APP_SECRET")}, "js_code": {code}, "grant_type": {"authorization_code"}}
	user, err := wxCall(ctx, "sns/jscode2session?"+query.Encode(), nil)
	if err != nil || user.OpenID == "" {
		return planning.Invalid
	}
	_, err = db.Exec(ctx, `INSERT INTO community.safety_subscription(device,openid,personal)
 SELECT id,$2,personal FROM community.devices WHERE id=$1
 ON CONFLICT(device) DO UPDATE SET openid=excluded.openid,personal=excluded.personal,requested=now(),attempted=NULL,sent=false`, device, user.OpenID)
	return err
}

// Claim before sending so concurrent instances never spend the same consent twice.
func notifySafety(ctx context.Context, db postgres.DB) error {
	if !wxEnabled() {
		return nil
	}
	token := ""
	for range 100 {
		var device int
		var openid string
		var personal bool
		err := db.QueryRow(ctx, `WITH due AS (
 SELECT q.device FROM community.safety_subscription q JOIN community.devices d ON d.id=q.device
 JOIN community.safety_days x ON x.resident=d.resident CROSS JOIN community.safety_clock
 WHERE q.attempted IS NULL AND q.personal=d.personal AND d.paired AND d.expires>now()
 AND x.day=local_now::date AND x.status IN ('待签到','超时待核实','跟进中')
 AND local_now>=x.day+x.deadline-CASE WHEN d.personal THEN interval '30 minutes' ELSE interval '0 minutes' END
 ORDER BY q.requested LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
 UPDATE community.safety_subscription q SET attempted=now() FROM due WHERE q.device=due.device RETURNING q.device,q.openid,q.personal`).Scan(&device, &openid, &personal)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if token == "" {
			auth, e := wxCall(ctx, "cgi-bin/stable_token", map[string]string{"grant_type": "client_credential", "appid": os.Getenv("WX_APP_ID"), "secret": os.Getenv("WX_APP_SECRET")})
			if e != nil || auth.Token == "" {
				_, _ = db.Exec(ctx, "UPDATE community.safety_subscription SET attempted=NULL WHERE device=$1 AND NOT sent", device)
				return errors.New("微信访问令牌获取失败")
			}
			token = auth.Token
		}
		text := "今日尚未确认，请联系核实"
		if personal {
			text = "请打开小程序报平安"
		}
		result, e := wxCall(ctx, "cgi-bin/message/subscribe/send?access_token="+url.QueryEscape(token), map[string]any{"touser": openid, "template_id": os.Getenv("WX_SAFETY_TEMPLATE"), "page": "pages/home/index", "data": map[string]any{os.Getenv("WX_SAFETY_FIELD"): map[string]string{"value": text}}})
		if e != nil {
			log.Printf("平安提醒发送失败 device=%d code=%d", device, result.Code)
			continue
		}
		_, err = db.Exec(ctx, "UPDATE community.safety_subscription SET sent=true WHERE device=$1 AND attempted IS NOT NULL", device)
		if err != nil {
			return err
		}
	}
	return nil
}

func runSafetyNotifications(ctx context.Context, db postgres.DB) {
	if !wxEnabled() {
		return
	}
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		if err := notifySafety(ctx, db); err != nil && ctx.Err() == nil {
			log.Printf("平安提醒失败 %v", err)
		}
	}
}
