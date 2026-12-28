export default defineAppConfig({
  pages: [
    "pages/index/index",
    "pages/home/index",
    "pages/people/index",
    "pages/person/index",
    "pages/share/index",
    "pages/calendar/index",
    "pages/profile/index",
    "pages/edit/index",
    "pages/bind/index",
    "pages/videos/index",
  ],
  window: {
    navigationBarTitleText: "安颐照护",
    navigationBarBackgroundColor: "#edf8f4",
    navigationBarTextStyle: "black",
    backgroundColor: "#f3f7f6",
    enablePullDownRefresh: true,
    backgroundTextStyle: "dark",
  },
});
