import { Text, Video, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { useEffect, useRef, useState } from "react";
import { ButtonX } from "../../components/UI";
import type { Playback } from "../../lib/videos";

const limit = 48 * 1024 * 1024;
function remove(path: string) {
  if (path)
    Taro.getFileSystemManager().unlink({ filePath: path, fail: () => {} });
}

export default function WechatPlayer({
  play,
  position,
  paused,
  retry,
}: {
  play: Playback;
  position: { current: number };
  paused: { current: boolean };
  retry: () => void;
}) {
  const [local, setLocal] = useState("");
  const [progress, setProgress] = useState<number>();
  const [failure, setFailure] = useState("");
  const stalled = useRef<() => void>(() => {});
  const deadline = useRef(0);
  const latest = useRef(play.url);
  latest.current = play.url;
  const temp = useRef("");
  const task = useRef<ReturnType<typeof Taro.downloadFile>>();
  const alive = useRef(true);
  const switching = useRef(false);
  const [skipHls, setSkipHls] = useState(false);
  const streaming = !skipHls && !!play.hls && !local;
  const src = local || (!skipHls && play.hls) || play.url;
  const initial = useRef({ src, time: position.current });
  if (initial.current.src !== src)
    initial.current = { src, time: position.current };

  // The native video being replaced may emit a final pause, error or time update.
  const active = () =>
    alive.current && initial.current.src === src && !switching.current;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      task.current?.abort?.();
      remove(temp.current);
    };
  }, []);
  useEffect(() => {
    // A poster or a play event alone doesn't mean frames are advancing.
    if (!switching.current)
      deadline.current = paused.current ? 0 : Date.now() + 8000;
    const timer = setInterval(() => {
      if (deadline.current && Date.now() >= deadline.current) stalled.current();
    }, 500);
    return () => clearInterval(timer);
  }, [src]);

  stalled.current = async () => {
    if (!alive.current || switching.current || failure) return;
    deadline.current = 0;
    if (streaming) {
      setSkipHls(true);
      return;
    }
    if (local) {
      setFailure("视频未能播放，请重试");
      return;
    }
    switching.current = true;
    setProgress(0);
    let tooLarge = false;
    try {
      const download = Taro.downloadFile({
        url: latest.current,
        timeout: 60000,
      });
      task.current = download;
      download.onProgressUpdate?.((event) => {
        if (!alive.current) return;
        if (
          Math.max(event.totalBytesExpectedToWrite, event.totalBytesWritten) >
          limit
        ) {
          tooLarge = true;
          download.abort();
          return;
        }
        setProgress(event.progress);
      });
      const file = await download;
      task.current = undefined;
      if (
        !alive.current ||
        tooLarge ||
        file.statusCode !== 200 ||
        !file.tempFilePath ||
        (file.dataLength || 0) > limit
      ) {
        remove(file.tempFilePath);
        throw new Error("unavailable");
      }
      temp.current = file.tempFilePath;
      switching.current = false;
      setLocal(file.tempFilePath);
      setProgress(undefined);
    } catch {
      if (alive.current)
        setFailure(
          tooLarge
            ? "视频较大，请切换到稳定网络后重试"
            : "视频加载失败，请检查网络后重试",
        );
    }
  };
  if (failure)
    return (
      <View className="action-stack">
        <Text className="video-error">{failure}</Text>
        <ButtonX onClick={retry}>重新播放</ButtonX>
      </View>
    );
  if (progress !== undefined)
    return <View className="video-buffer">正在切换播放方式 · {progress}%</View>;
  return (
    <Video
      key={src}
      id="care-video"
      src={src}
      poster={play.cover}
      initialTime={initial.current.time}
      autoplay={!paused.current}
      controls
      showFullscreenBtn
      showPlayBtn
      enablePlayGesture
      showCenterPlayBtn
      objectFit="contain"
      className="video-player"
      onTimeUpdate={(e) => {
        if (!active() || paused.current) return;
        const current = e.detail.currentTime;
        if (!Number.isFinite(current) || current < 0) return;
        if (current !== position.current) deadline.current = Date.now() + 8000;
        position.current = current;
      }}
      onWaiting={() => {
        if (active() && !paused.current && !deadline.current)
          deadline.current = Date.now() + 8000;
      }}
      onPlay={() => {
        if (!active()) return;
        paused.current = false;
        if (!deadline.current) deadline.current = Date.now() + 8000;
      }}
      onPause={() => {
        if (active()) {
          paused.current = true;
          deadline.current = 0;
        }
      }}
      onEnded={() => {
        if (!active()) return;
        deadline.current = 0;
        paused.current = true;
        position.current = 0;
      }}
      onError={() => {
        if (active()) stalled.current();
      }}
    />
  );
}
