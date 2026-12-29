package video

import (
	"context"
	"time"
)

// Credentials only authorize a single upload target. Long-lived cloud keys never leave the server.
type Upload struct {
	Domain    string `json:"domain,omitempty"`
	UploadID  string `json:"uploadId,omitempty"`
	Bucket    string `json:"bucket"`
	Region    string `json:"region"`
	Key       string `json:"key"`
	SecretID  string `json:"secretId"`
	SecretKey string `json:"secretKey"`
	Token     string `json:"token"`
	Start     int64  `json:"start"`
	Expires   int64  `json:"expires"`
	Session   string `json:"-"`
}
type Media struct {
	Ready       bool
	Failed      bool
	Path, Cover string
	Duration    float64
	Size        int64
}
type Playback struct {
	HLS     string `json:"hls,omitempty"`
	URL     string `json:"url"`
	Cover   string `json:"cover"`
	Expires int64  `json:"expires"`
}
type Provider interface {
	Check(context.Context) error
	Apply(context.Context, string, string, int64) (Upload, error)
	Commit(context.Context, string) (string, error)
	Process(context.Context, string, string, int64, string) (string, error)
	Inspect(context.Context, string, string) (Media, error)
	Delete(context.Context, string, string) error
	Playback(string, string, time.Time) (Playback, error)
	Host() string
	Limits() (int64, float64)
}
