import { api } from "./api";
import { session } from "./session";
export type CareVideo = {
  id: number;
  title: string;
  description: string;
  category: string;
  recorded: string;
  state: string;
  error: string;
  duration: number;
  cover?: string;
  retry: boolean;
  residents?: { id: number; name: string; visible: boolean }[];
};
export type VideoList = {
  items: CareVideo[];
  next: number;
  enabled: boolean;
  maxBytes: number;
  maxSeconds: number;
};
export type Playback = { hls?: string; url: string; cover: string; expires: number };
export type UploadTicket = {
  id: number;
  upload: {
    uploadId?: string;
    domain?: string;
    bucket: string;
    region: string;
    key: string;
    secretId: string;
    secretKey: string;
    token: string;
    start: number;
    expires: number;
  };
};
export const videoStates: Record<string, string> = {
  uploading: "上传中",
  processing: "处理中",
  ready: "可播放",
  failed: "处理失败",
  deleting: "删除中",
};
export function videos(resident: number, before = 0): Promise<VideoList> {
  if (session()?.demo)
    return Promise.resolve({
      items: [],
      next: 0,
      enabled: false,
      maxBytes: 0,
      maxSeconds: 0,
    });
  return session()?.mode === "family"
    ? api("family", "POST", { token: session()?.token, mode: "videos", before })
    : api(`videos?resident=${resident}&before=${before}`);
}
export function playback(videoID: number): Promise<Playback> {
  return session()?.mode === "family"
    ? api("family", "POST", {
        token: session()?.token,
        mode: "videoPlayback",
        videoID,
      })
    : api(`videos/${videoID}/playback`, "POST", {});
}
export function uploadFile(
  ticket: UploadTicket,
  file: string | File,
  size: number,
  progress: (n: number) => void,
) {
  const u = ticket.upload;
  const COS =
    process.env.TARO_ENV === "weapp"
      ? require("cos-wx-sdk-v5")
      : require("cos-js-sdk-v5");
  const client = new COS({
    Protocol: "https:",
    SimpleUploadMethod: "putObject",
    AutoSwitchHost: false,
    ...(u.domain ? { Domain: u.domain } : {}),
    getAuthorization: (_: unknown, callback: Function) =>
      callback({
        TmpSecretId: u.secretId,
        TmpSecretKey: u.secretKey,
        SecurityToken: u.token,
        StartTime: u.start,
        ExpiredTime: u.expires,
      }),
  });
  let task = "",
    cancelled = false;
  const done = new Promise<void>((resolve, reject) =>
    client.uploadFile(
      {
        Bucket: u.bucket,
        Region: u.region,
        Key: u.key,
        ...(process.env.TARO_ENV === "weapp"
          ? { FilePath: file }
          : { Body: file }),
        ...(u.uploadId
          ? {
              UploadData: {
                UploadId: u.uploadId,
                PartList: Array.from(
                  { length: Math.ceil(size / (5 * 1024 * 1024)) },
                  (_, i) => ({
                    PartNumber: i + 1,
                    Uploaded: false,
                    ETag: null,
                  }),
                ),
              },
            }
          : {}),
        SliceSize: 5 * 1024 * 1024,
        onTaskReady: (id: string) => {
          task = id;
          if (cancelled) client.cancelTask(id);
        },
        onProgress: (info: { percent: number }) => {
          if (!cancelled) progress(Math.round(info.percent * 100));
        },
      },
      (err: unknown) =>
        err ? reject(new Error("上传中断，请检查网络后重试")) : resolve(),
    ),
  );
  return {
    done,
    cancel: () => {
      cancelled = true;
      if (task) client.cancelTask(task);
    },
  };
}
