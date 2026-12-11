/* ============================================================
   口琴简谱 · 页面逻辑
   ------------------------------------------------------------
   · 谱面排版交给 jpFun：raw 记谱 → jpFun DSL → SVG
   · 「音名 / 指法」两行用 @voice 的歌词槽，由引擎自动与音符对齐
   · 播放用 jpFun 的 playback 计划 + WebAudio 合成
   ============================================================ */
(function(){
  'use strict';
  var C = window.HarmonicaConvert;
  var J = window.jpfun;
  var el = function(id){ return document.getElementById(id); };

  var params = new URLSearchParams(location.search);
  var songs = window.SONGS || [];
  var song = null;
  for(var i=0; i<songs.length; i++){ if(songs[i].id === params.get('id')){ song = songs[i]; break; } }
  if(!song) song = songs[0];
  if(!song){ el('songTitle').textContent = '曲库是空的'; return; }
  window.CURRENT_SONG = song;

  var state = {
    keyPc: song.key || 0,
    cmpKey: '',
    parenBeats: 0.5,
    harm: song.harm || 'c',
    layout: 'solo',
    octShift: 0,
    bpm: song.bpm || 90,
    barsPerRow: 4,
    showNames: true,
    showFing: true,
    raw: song.raw || ''
  };

  var current = null;          /* 当前这次渲染的结果 */
  var audioCtx = null, playing = false, rafId = 0, activeOsc = [];

  /* ---------------- 工具 ---------------- */
  function fracValue(f){
    if(f == null) return 0;
    if(typeof f.numerator === 'number') return f.numerator / f.denominator;
    if(typeof f._numerator === 'number') return f._numerator / f._denominator;
    return Number(f) || 0;
  }
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];
    });
  }
  function keyName(pc){ return C.KEY_NAME[pc] || 'C'; }

  /* 没有内容的卡片整张藏掉，别在页面上留一个空框 */
  function setBlock(id, html){
    var box = el(id);
    box.innerHTML = html || '';
    var card = box.closest('.card');
    if(card) card.classList.toggle('hidden', !String(html || '').trim());
  }

  /* ---------------- 谱面渲染 ---------------- */
  function build(opts){
    var src = {
      id: song.id, key: state.keyPc, time: song.time, bpm: state.bpm,
      harm: state.harm, raw: state.raw
    };
    var res = C.toJpfun(src, {
      keyPc: state.keyPc,
      parenBeats: state.parenBeats,
      bpm: state.bpm,
      sameKey: state.harm === 'key',
      harmPc: state.harm === 'key' ? state.keyPc : 0,
      layout: state.layout,
      octShift: state.octShift,
      barsPerRow: state.barsPerRow,
      rows: opts.rows || ['name', 'fing']
    });
    var compiled = J.compileScore(res.source);
    var pages = J.renderLayoutPagesToSvg(compiled.layout);
    return { res: res, compiled: compiled, pages: pages };
  }

  /* 给 SVG 加工：深 / 半指法上色，音符加 title 提示 */
  function decorate(svg, res){
    /* 粗体 = 深（按住变音键），斜体 = 半（半压变音键） */
    svg = svg.replace(/<text([^>]*font-weight="bold"[^>]*)>/g,
      '<text$1 style="fill:#2563eb">');
    svg = svg.replace(/<text([^>]*font-style="italic"[^>]*)>/g,
      '<text$1 style="fill:#b45309">');
    /* 音符提示：音名 / 实际音高 / 指法 */
    var notes = res.notes;
    var idx = 0;
    svg = svg.replace(/<g data-kind="note">/g, function(m){
      var n = notes[idx++];
      if(!n) return m;
      var tip = n.rest ? '休止'
        : n.named + (n.sounding && n.sounding !== n.named ? '（发 ' + n.sounding + '）' : '')
          + (n.written && n.written !== n.named ? '（谱面记作 ' + n.written + '）' : '')
          + ' · ' + (n.fg && n.fg.hole ? n.fingLabel + ' 孔' : '这把位吹不出');
      return '<g data-kind="note"><title>' + esc(tip) + '</title>';
    });
    return svg;
  }

  function render(){
    stop();
    var rows = [];
    if(state.showNames) rows.push('name');
    if(state.showFing) rows.push('fing');
    if(!rows.length) rows = ['name'];

    var built = build({ rows: rows });
    current = built;
    var res = built.res;

    var box = el('score');
    box.innerHTML = built.pages.map(function(svg){ return decorate(svg, res); }).join('');

    /* 头部信息 */
    el('mKey').textContent = '1=' + keyName(state.keyPc);
    el('mTime').textContent = res.time;
    el('mBpm').textContent = state.bpm;
    el('mBar').textContent = res.barCount;
    el('harmKeyName').textContent = keyName(state.harm === 'key' ? state.keyPc : 0);

    renderCompare();
    buildFingTable();
  }

  /* 对照：同一串数字在另一个调号下读作什么 */
  function renderCompare(){
    var cbox = el('compare');
    if(state.cmpKey === '' || state.cmpKey == null){
      cbox.classList.add('hidden');
      cbox.innerHTML = '';
      return;
    }
    var cmpPc = parseInt(state.cmpKey, 10);
    var built = build({ rows: ['name'] });
    var res = built.res;
    /* 换调号重算：同一串数字，另一个调号 */
    var alt = C.toJpfun({
      id: song.id, key: cmpPc, time: song.time, bpm: state.bpm, harm: state.harm, raw: state.raw
    }, {
      keyPc: cmpPc,
      parenBeats: state.parenBeats,
      bpm: state.bpm,
      sameKey: state.harm === 'key',
      harmPc: state.harm === 'key' ? cmpPc : 0,
      layout: state.layout,
      octShift: state.octShift,
      barsPerRow: state.barsPerRow,
      rows: ['name']
    });
    var altCompiled = J.compileScore(alt.source);
    var altPages = J.renderLayoutPagesToSvg(altCompiled.layout);
    cbox.classList.remove('hidden');
    cbox.innerHTML =
      '<div class="sheet-head"><div class="sheet-title" style="font-size:17px">同一串数字在 1=' + keyName(cmpPc) + ' 下读作</div>'
      + '<div class="meta"><div><b>1=' + keyName(cmpPc) + '</b></div>'
      + '<div style="max-width:420px;color:var(--sub)">数字（级数）不变，只是实际音高与音名变了</div></div></div>'
      + '<div class="score-wrap">' + altPages.map(function(svg){ return decorate(svg, alt); }).join('') + '</div>';
  }

  /* ---------------- 指法对照表 ---------------- */
  function buildFingTable(){
    var L = C.LAYOUTS[state.layout] || C.LAYOUTS.solo;
    var harmPc = state.harm === 'key' ? state.keyPc : 0;
    var root = 60 + harmPc;
    var html = '<div class="frow fhead"><span>孔位</span><span>不按键</span><span>按键（深）</span><span>半键（半）</span></div>';
    for(var i=0; i<L.list.length; i++){
      var hole = L.list[i];
      var pairs = [['blow','吹'],['draw','吸']];
      for(var j=0; j<pairs.length; j++){
        var nat = root + hole[pairs[j][0]];
        html += '<div class="frow"><span class="fh">' + hole.h + ' ' + pairs[j][1] + '</span>'
          + '<span>' + C.pitchName(nat, harmPc) + '</span>'
          + '<span class="deep">' + C.pitchName(nat + 1, harmPc) + '</span>'
          + '<span class="half">' + C.pitchName(nat - 1, harmPc) + '</span></div>';
      }
    }
    el('fingTable').innerHTML = html;
    el('fingTitle').textContent = keyName(harmPc) + ' 调口琴指法对照 · ' + L.label;
    el('fingHint').innerHTML = '变音键按到底＝<b class="deep">深</b>（该孔自然音升半音），按一半＝<b class="half">半</b>（簧片受压，音降半音）。'
      + (state.layout === 'solo'
        ? ' 12 孔 Solo 布局，C 大调第一把位＝<b>1 吹 2 吸 3 吹 4 吸 5 吹 6 吸 7 吹</b>（口诀 135 吹 2467 吸）。'
        : ' 10 孔里希特布局，1 孔吹＝中音 C，吸 1＝D、吸 2＝G、吸 3＝B、吸 4＝D、吸 5＝F、吸 6＝A、吸 7＝B、吸 8＝D、吸 9＝F、吸 10＝A（2 吸与 3 吹同为 G，是里希特布局的固有特点）。');
    el('fingLegend').innerHTML = '<b>指法读法</b>：<span class="plain">吹3</span> 直接吹 · '
      + '<span class="deep">深吹3</span> 按住变音键，音升半音 · '
      + '<span class="half">半吹3</span> 半压变音键，音降半音 · '
      + '<span class="warn">?</span> 这把位实在吹不出的音'
      + '<br><b>谱面下方「指法」行</b>只写「吹3 / 吸3」这样的短写法，'
      + '按住变音键的用<span class="deep">蓝色加粗</span>、半压的用<span class="half">橙色斜体</span>标出来，鼠标停在音符上也有完整写法。';
  }

  /* ---------------- 播放 ---------------- */
  function stop(){
    playing = false;
    if(rafId){ cancelAnimationFrame(rafId); rafId = 0; }
    activeOsc.forEach(function(o){ try{ o.stop(); }catch(e){} try{ o.disconnect(); }catch(e){} });
    activeOsc = [];
    var playing0 = document.querySelectorAll('.score g.playing');
    for(var i=0; i<playing0.length; i++){
      playing0[i].classList.remove('playing');
      var hl = playing0[i].querySelector('rect.hl');
      if(hl && hl.parentNode) hl.parentNode.removeChild(hl);
    }
  }

  function play(){
    stop();
    if(!current) return;
    if(!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(audioCtx.state === 'suspended') audioCtx.resume();

    var plan = J.compilePlayback(current.compiled.lowering);
    var bpm = state.bpm;
    var spb = 60 / bpm;
    var t0 = audioCtx.currentTime + 0.12;

    /* 音符事件：noteId → 起止时间 */
    var on = {}, off = {};
    for(var i=0; i<plan.events.length; i++){
      var ev = plan.events[i];
      if(ev.kind === 'note-on') on[ev.noteId] = ev;
      else if(ev.kind === 'note-off') off[ev.noteId] = ev;
    }
    /* 谱面上的音符组（按出现顺序），跳过休止 */
    var groups = document.querySelectorAll('.score g[data-kind="note"]');
    var flats = current.res.notes;
    var sounding = [];
    for(var k=0; k<flats.length; k++) if(!flats[k].rest) sounding.push(k);

    var notes = [];
    for(var id in on){
      if(!Object.prototype.hasOwnProperty.call(on, id)) continue;
      var a = on[id], b = off[id];
      var start = fracValue(a.at), end = b ? fracValue(b.at) : start + 1;
      notes.push({ id: Number(id), start: start, end: end, midi: a.midi });
    }
    notes.sort(function(x, y){ return x.start - y.start; });

    notes.forEach(function(n){
      var t = t0 + n.start * spb;
      var dur = Math.max(0.09, (n.end - n.start) * spb * 0.92);
      var midi = n.midi + state.octShift * 12;
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.02);
      g.gain.setValueAtTime(0.22, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g).connect(audioCtx.destination);
      osc.start(t); osc.stop(t + dur + 0.05);
      activeOsc.push(osc);
      n.t0 = t; n.t1 = t + (n.end - n.start) * spb;
      var flatIdx = sounding[n.id];
      n.el = groups[flatIdx] || null;
    });

    var end = t0 + (notes.length ? notes[notes.length-1].end : 0) * spb;
    playing = true;

    function tick(){
      if(!playing) return;
      var now = audioCtx.currentTime;
      var act = null;
      for(var i=0; i<notes.length; i++){
        if(now >= notes[i].t0 && now < notes[i].t1){ act = notes[i]; break; }
      }
      var all = document.querySelectorAll('.score g.playing');
      for(var j=0; j<all.length; j++){
        all[j].classList.remove('playing');
        var hl = all[j].querySelector('rect.hl');
        if(hl && hl.parentNode) hl.parentNode.removeChild(hl);
      }
      if(act && act.el){
        act.el.classList.add('playing');
        var t = act.el.querySelector('text');
        if(t && !act.el.querySelector('rect.hl')){
          var x = parseFloat(t.getAttribute('x')), y = parseFloat(t.getAttribute('y'));
          var r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          r.setAttribute('x', x - 11); r.setAttribute('y', y - 19);
          r.setAttribute('width', 22); r.setAttribute('height', 25);
          r.setAttribute('rx', 5); r.setAttribute('class', 'hl');
          act.el.insertBefore(r, t);
        }
        var box = act.el.getBoundingClientRect();
        var top = box.top + window.scrollY;
        if(top < window.scrollY + 80 || top > window.scrollY + window.innerHeight - 80)
          window.scrollTo({ top: top - window.innerHeight / 2, behavior: 'smooth' });
      }
      if(now > end + 0.15){ stop(); return; }
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------- 初始化 ---------------- */
  function init(){
    document.title = '《' + song.title + '》· 口琴简谱';
    el('songTitle').textContent = '《' + song.title + '》· 口琴简谱';
    el('listen').innerHTML = '<span class="listen-label">听原曲</span>'
      + '<a href="https://music.163.com/#/search/m/?s=' + encodeURIComponent(song.title + ' ' + (song.artist || '')) + '" target="_blank" rel="noopener">网易云音乐</a>'
      + '<a href="https://search.bilibili.com/all?keyword=' + encodeURIComponent(song.title + ' ' + (song.artist || '')) + '" target="_blank" rel="noopener">B 站</a>'
      + '<a href="https://www.youtube.com/results?search_query=' + encodeURIComponent(song.title + ' ' + (song.artist || '')) + '" target="_blank" rel="noopener">YouTube</a>'
      + '<span class="listen-hint">站点不存音频，点链接到各平台自己放</span>';
    el('songSub').innerHTML = '<b>' + esc(song.artist) + '</b>' + (song.year ? ' · ' + song.year : '')
      + (song.work ? ' · ' + esc(song.work) : '')
      + (song.credits ? '<br>' + esc(song.credits) : '')
      + '<br>点下面「编辑谱面」可改谱，工具栏可换调号 / 换口琴 / 播放 / 打印。';
    el('crumb').textContent = song.artist + ' · ' + song.title;
    el('sheetTitle').textContent = song.title;
    el('sheetArtist').textContent = song.artist + (song.year ? ' · ' + song.year : '');
    /* info 在 songs.js 里就是写好的 HTML 段落，直接用，别转义 */
    el('songInfo').innerHTML = (song.info || []).map(function(p){ return '<p>' + p + '</p>'; }).join('');
    setBlock('lyrics', song.lyrics);
    setBlock('ref', song.ref);
    el('refTitle').textContent = song.refTitle || '原版对照';
    el('refSource').textContent = song.refSource || '';
    el('editor').value = state.raw;
    el('bpm').value = state.bpm;
    el('bpmVal').textContent = state.bpm;
    el('keySel').value = String(state.keyPc);

    ['keySel','cmpSel','rhythmSel','harmSel','layoutSel','octSel','barsSel','showNames','showFing'].forEach(function(id){
      var e = el(id);
      if(!e) return;
      e.addEventListener('change', function(){
        stop();
        state.keyPc = parseInt(el('keySel').value, 10);
        state.cmpKey = el('cmpSel').value;
        state.parenBeats = parseFloat(el('rhythmSel').value) || 0.5;
        state.harm = el('harmSel').value;
        state.layout = el('layoutSel').value;
        state.octShift = parseInt(el('octSel').value, 10) || 0;
        state.barsPerRow = el('barsSel').value === 'auto' ? 'auto' : parseInt(el('barsSel').value, 10);
        state.showNames = el('showNames').checked;
        state.showFing = el('showFing').checked;
        render();
      });
    });
    el('bpm').addEventListener('input', function(){
      state.bpm = parseInt(el('bpm').value, 10);
      el('bpmVal').textContent = el('bpm').value;
      el('mBpm').textContent = el('bpm').value;
      stop();
    });
    el('bpm').addEventListener('change', function(){ stop(); });

    el('play').addEventListener('click', function(){ playing ? stop() : play(); });
    el('stop').addEventListener('click', stop);
    el('printBtn').addEventListener('click', function(){ window.print(); });

    el('editBtn').addEventListener('click', function(){
      var card = el('editCard');
      card.classList.toggle('hidden');
      if(!card.classList.contains('hidden')) el('editor').focus();
    });
    el('restore').addEventListener('click', function(){
      state.raw = song.raw || '';
      el('editor').value = state.raw;
      stop();
      render();
    });
    var timer = null;
    el('editor').addEventListener('input', function(){
      if(timer) clearTimeout(timer);
      timer = setTimeout(function(){
        state.raw = el('editor').value;
        stop();
        render();
      }, 350);
    });

    render();
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
