/* =========================================================
   mistakes.js - まちがえた問題を覚えておいて、次から混ぜて出す
   （社会・理科・英語のアプリで同じファイルを使っています）

   記録はこの端末のブラウザの中（localStorage）だけに残ります。
   サーバーには何も送りません。

   ・まちがえた問題は「まだ覚えていない問題」として記録する
   ・あとで 2 回続けて正解したら記録から消す（覚えた扱い）
   ・出題するとき、10問中3問（3割）まで、記録にある問題を混ぜる
     （「すべて」を選んだときは全部出るので、混ぜる必要はない）

   使い方（app.js から）:
     Mistakes.mix("アプリ名", シャッフル済みの候補, 出題数, 問題→ID)
     Mistakes.record("アプリ名", ID, 正解したか)
     Mistakes.hint("アプリ名", 候補, 問題→ID)   … スタート画面の案内文
   ========================================================= */
(function () {
  "use strict";

  var PREFIX = "mistakes-v1:";
  var MIX_RATE = 0.3;      // 10問中3問
  var STREAK_TO_CLEAR = 2; // 2回続けて正解したら覚えた扱い

  function load(app) {
    try {
      var raw = window.localStorage.getItem(PREFIX + app);
      var data = raw ? JSON.parse(raw) : {};
      return data && typeof data === "object" ? data : {};
    } catch (e) {
      return {};
    }
  }

  function save(app, data) {
    try {
      window.localStorage.setItem(PREFIX + app, JSON.stringify(data));
    } catch (e) {
      /* 保存できない（プライベートブラウズなど）ときは何もしない */
    }
  }

  function shuffle(array) {
    var a = array.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // 答えを記録する
  function record(app, id, correct) {
    if (!id) return;
    var data = load(app);
    var e = data[id];
    if (!correct) {
      data[id] = { w: (e ? e.w : 0) + 1, s: 0, t: Date.now() };
    } else if (e) {
      e.s = (e.s || 0) + 1;
      if (e.s >= STREAK_TO_CLEAR) delete data[id];
    } else {
      return; // 記録にない問題の正解は、何も残さない
    }
    save(app, data);
  }

  // 自分で「正解にする」に直したとき：直前の「まちがえた」を取り消す
  function undoWrong(app, id) {
    var data = load(app);
    var e = data[id];
    if (!e) return;
    if (e.w <= 1) delete data[id];
    else { e.w -= 1; e.s = 0; }
    save(app, data);
  }

  function pendingIn(app, pool, idOf) {
    var data = load(app);
    return pool.filter(function (q) { return Object.prototype.hasOwnProperty.call(data, idOf(q)); });
  }

  // 出題する問題を選ぶ。pool はシャッフル済みの候補
  function mix(app, pool, count, idOf) {
    if (count === "all" || pool.length <= count) return pool;
    var maxReview = Math.round(count * MIX_RATE);
    var review = shuffle(pendingIn(app, pool, idOf)).slice(0, maxReview);
    var rest = pool.filter(function (q) { return review.indexOf(q) < 0; })
                   .slice(0, count - review.length);
    return shuffle(review.concat(rest));
  }

  function isPending(app, id) {
    return Object.prototype.hasOwnProperty.call(load(app), id);
  }

  // スタート画面の案内文（記録がなければ空文字）
  function hint(app, pool, idOf) {
    var n = pendingIn(app, pool, idOf).length;
    return n > 0 ? "前にまちがえた問題が " + n + " 問あります（10問なら3問まで混ぜて出します）。" : "";
  }

  // iPhone などで記録が自動で消されにくくなるよう、保存の継続をお願いしておく
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  } catch (e) { /* 対応していなければ何もしない */ }

  window.Mistakes = {
    record: record,
    undoWrong: undoWrong,
    mix: mix,
    hint: hint,
    isPending: isPending,
  };
})();
