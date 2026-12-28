package video

import (
	vod "github.com/tencentcloud/tencentcloud-sdk-go/tencentcloud/vod/v20180717"
	"testing"
	"time"
)

func TestDocumentedPlaybackVector(t *testing.T) {
	got, err := signed("example.com", "24FEQmTzro4V5u3D5epW", "/dir1/dir2/myVideo.mp4", time.Unix(1517400000, 0), "72d4cd1101")
	want := "https://example.com/dir1/dir2/myVideo.mp4?t=5a71afc0&us=72d4cd1101&sign=3d8488faeb37d52d6bf63b63c1b171c3"
	if err != nil || got != want {
		t.Fatalf("documented URL interoperability failed: %v", err)
	}
	for _, p := range []string{"https://other/video.mp4", "//other/video.mp4", "/a/../secret", "/a.mp4?x=y", "/a\\b.mp4"} {
		if _, e := signed("example.com", "examplekey", p, time.Now(), "test"); e == nil {
			t.Fatalf("accepted invalid path %q", p)
		}
	}
}
func TestCompatibleMedia(t *testing.T) {
	v := Tencent{transcode: 100, maxSeconds: 1200}
	m := &vod.MediaInfo{BasicInfo: &vod.MediaBasicInfo{CoverUrl: ptr("https://media.example.com/a/cover.jpg")}, TranscodeInfo: &vod.MediaTranscodeInfo{TranscodeSet: []*vod.MediaTranscodeItem{{Definition: ptr(int64(100)), Url: ptr("https://media.example.com/a/video.mp4"), Container: ptr("mp4"), Duration: ptr(float64(60)), VideoStreamSet: []*vod.MediaVideoStreamItem{{Codec: ptr("h264")}}}}}}
	if !v.media(m).Ready {
		t.Fatal("silent H264 video should play")
	}
	m.TranscodeInfo.TranscodeSet[0].VideoStreamSet[0].Codec = ptr("hevc")
	if v.media(m).Ready {
		t.Fatal("HEVC output must not be published as compatible")
	}
	m.TranscodeInfo.TranscodeSet[0].VideoStreamSet[0].Codec = ptr("h264")
	m.TranscodeInfo.TranscodeSet[0].Duration = ptr(float64(1201))
	if v.media(m).Ready {
		t.Fatal("duration limit ignored")
	}
}
