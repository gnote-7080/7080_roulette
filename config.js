// Leave blank on GitHub Pages to store draws in each visitor's browser.
window.ROULETTE_API = "";

// Edit the six songs for each month here, then upload config.js to GitHub.
window.ROULETTE_MONTHLY_SONGS = {
  // "2027-01": [
  //   {title: "곡명", artist: "가수", url: "https://www.youtube.com/watch?v=영상ID"},
  //   ... 나머지 다섯 곡
  // ]
};

window.ROULETTE_EXAMPLE_SONGS = [
  ["바람이 불어오는 곳", "김광석"], ["사랑으로", "해바라기"],
  ["젊은 그대", "김수철"], ["그대 그리고 나", "소리새"],
  ["꿈의 대화", "이범용·한명훈"], ["나 어떡해", "샌드페블즈"]
].map(([title, artist]) => ({
  title, artist,
  url: "https://www.youtube.com/results?search_query=" + encodeURIComponent(artist + " " + title + " 기타 연주")
}));
