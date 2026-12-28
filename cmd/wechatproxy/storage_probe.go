package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// This opt-in diagnostic only serves the single non-sensitive sample configured
// by the operator. Resident videos must use the application's resident grants.
type storageProbe struct {
	upstream, env, fileID string
	authClient            *http.Client
	cloudClient           *http.Client
	cloudEndpoint         string
	active                chan struct{}
}

const storageProbePath = "/api/storage-probe/playback"

func noRedirect(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }

func storageProbeFromEnv(next http.Handler) (http.Handler, error) {
	env, fileID := os.Getenv("STORAGE_PROBE_ENV"), os.Getenv("STORAGE_PROBE_FILE_ID")
	if env == "" && fileID == "" {
		return next, nil
	}
	if env == "" || strings.ContainsAny(env, "/.\\\r\n ") ||
		!strings.HasPrefix(fileID, "cloud://"+env+".") {
		return nil, errors.New("STORAGE_PROBE_ENV and STORAGE_PROBE_FILE_ID must identify the same cloud environment")
	}
	parts := strings.SplitN(strings.TrimPrefix(fileID, "cloud://"+env+"."), "/", 2)
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" || strings.ContainsAny(fileID, "\r\n") {
		return nil, errors.New("invalid STORAGE_PROBE_FILE_ID")
	}
	p := &storageProbe{
		upstream: strings.TrimSuffix(os.Getenv("UPSTREAM_URL"), "/"),
		env:      env, fileID: fileID,
		authClient: &http.Client{Timeout: 5 * time.Second, CheckRedirect: noRedirect},
		// Cloud Run's documented open-API ingress injects its own credentials.
		// Keep this internal request off HTTP_PROXY and never return those credentials.
		cloudClient:   &http.Client{Timeout: 8 * time.Second, CheckRedirect: noRedirect, Transport: &http.Transport{Proxy: nil}},
		cloudEndpoint: "http://api.weixin.qq.com/tcb/batchdownloadfile",
		active:        make(chan struct{}, 4),
	}
	return p.wrap(next), nil
}

func probeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func probeError(w http.ResponseWriter, status int, message string) {
	probeJSON(w, status, map[string]string{"error": message})
}

func (p *storageProbe) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != storageProbePath {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", "POST")
			probeError(w, 405, "请使用 POST 请求")
			return
		}
		if r.URL.RawPath != "" || r.URL.RawQuery != "" || strings.Split(r.Header.Get("Content-Type"), ";")[0] != "application/json" {
			probeError(w, 400, "请求格式错误")
			return
		}
		// The caller cannot select a cloud file, environment, account or duration.
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1024))
		var input map[string]json.RawMessage
		if err != nil || json.Unmarshal(body, &input) != nil || input == nil || len(input) != 0 {
			probeError(w, 400, "测试请求只接受空对象")
			return
		}
		cookie, err := r.Cookie("anyi_session")
		if err != nil || cookie.Value == "" {
			probeError(w, 401, "请先登录平台管理员账号")
			return
		}
		select {
		case p.active <- struct{}{}:
			defer func() { <-p.active }()
		default:
			probeError(w, 429, "检测请求较多，请稍后再试")
			return
		}
		check, err := http.NewRequestWithContext(r.Context(), http.MethodGet, p.upstream+"/api/me", nil)
		if err != nil {
			probeError(w, 503, "账号服务暂时不可用")
			return
		}
		check.AddCookie(cookie)
		for _, key := range []string{"Origin", "Sec-Fetch-Site"} {
			check.Header.Set(key, r.Header.Get(key))
		}
		response, err := p.authClient.Do(check)
		if err != nil {
			probeError(w, 503, "账号服务暂时不可用")
			return
		}
		defer response.Body.Close()
		if response.StatusCode == 401 || response.StatusCode == 403 {
			probeError(w, response.StatusCode, "账号已失效或没有访问权限")
			return
		}
		var identity struct {
			User struct {
				ID   int  `json:"id"`
				Root bool `json:"root"`
			} `json:"user"`
		}
		if response.StatusCode != 200 || json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&identity) != nil {
			probeError(w, 503, "无法确认账号权限")
			return
		}
		if identity.User.ID <= 0 || !identity.User.Root {
			probeError(w, 403, "此样片检测仅向平台管理员开放")
			return
		}
		started := time.Now()
		payload, _ := json.Marshal(map[string]any{
			"env":       p.env,
			"file_list": []any{map[string]any{"fileid": p.fileID, "max_age": 60}},
		})
		cloud, err := http.NewRequestWithContext(r.Context(), http.MethodPost, p.cloudEndpoint, bytes.NewReader(payload))
		if err != nil {
			probeError(w, 503, "云存储接口未配置")
			return
		}
		cloud.Header.Set("Content-Type", "application/json")
		result, err := p.cloudClient.Do(cloud)
		if err != nil {
			probeError(w, 502, "暂时无法获取云文件地址")
			return
		}
		defer result.Body.Close()
		var output struct {
			Code  int `json:"errcode"`
			Files []struct {
				ID     string `json:"fileid"`
				URL    string `json:"download_url"`
				Status int    `json:"status"`
			} `json:"file_list"`
		}
		if result.StatusCode != 200 || json.NewDecoder(io.LimitReader(result.Body, 64<<10)).Decode(&output) != nil {
			probeError(w, 502, "云存储返回异常，请检查开放接口配置")
			return
		}
		if output.Code != 0 {
			probeError(w, 502, fmt.Sprintf("云存储接口返回错误 %d，请检查开放接口配置", output.Code))
			return
		}
		if len(output.Files) != 1 || output.Files[0].ID != p.fileID || output.Files[0].Status != 0 {
			probeError(w, 502, "无法获取配置的测试样片")
			return
		}
		u, err := url.Parse(output.Files[0].URL)
		if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" ||
			(!strings.HasSuffix(u.Hostname(), ".tcb.qcloud.la") && !strings.HasSuffix(u.Hostname(), ".myqcloud.com")) {
			probeError(w, 502, "云存储返回了非预期地址")
			return
		}
		// Validate the destination without rewriting the provider's signed URL.
		// URL.String can change escaping in filenames containing spaces and parentheses.
		probeJSON(w, 200, map[string]any{"url": output.Files[0].URL, "expires": started.Add(time.Minute).Unix()})
	})
}
