// The phone page (phone/) tracks everyone in the room with MoveNet and sends 13 keypoints per person:
// { t: 'b', vw, vh, p: [[x, y, score] × 13, ...] }, x and y as fractions of the picture. phonePoses() lays
// those out as MediaPipe pose landmarks (33 per person), which is what BodyTracker (body.js) reads.
const MP = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]; // MediaPipe index of each phone keypoint

export function phonePoses(msg) {
  const people = msg?.p?.length ? msg.p : msg?.l ? [msg.l] : [];
  return people.filter(l => l && l.length >= 39).map(l => {
    const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    MP.forEach((m, i) => { lm[m] = { x: l[3 * i], y: l[3 * i + 1], visibility: l[3 * i + 2] }; });
    return lm;
  });
}
