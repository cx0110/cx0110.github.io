/* ============================================================
   口琴简谱 · 记谱转换与音乐计算（浏览器 / Node 共用）
   ------------------------------------------------------------
   · 记谱语义沿用旧站：数字谱 1-7、升降号、八度点、附点、延长线、括号音。
   · 时值换算成 jpFun 的减时线 / 附点 / 增时线组合，总时值与旧站逐音一致。
   · 音名与半音阶口琴指法算法逐字移植自旧站 assets/app.js。
   · 输出 jpFun DSL：@voice 的歌词槽承载「音名行 + 指法行」，由引擎自动对齐。
   ============================================================ */
(function (global) {
  'use strict';

  /* ============================ 音高与音名 ============================ */
  var MAJ = {1:0,2:2,3:4,4:5,5:7,6:9,7:11};
  var LETTER_PC = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  var PC_NAME = ['C','C\u266f','D','D\u266f','E','F','F\u266f','G','G\u266f','A','A\u266f','B'];
  var SCALE_LETTERS = {
    0:[['C',0],['D',0],['E',0],['F',0],['G',0],['A',0],['B',0]],
    1:[['C',1],['D',1],['E',1],['F',1],['G',1],['A',1],['B',1]],
    2:[['D',0],['E',0],['F',1],['G',0],['A',0],['B',0],['C',1]],
    3:[['E',-1],['F',0],['G',0],['A',-1],['B',-1],['C',0],['D',0]],
    4:[['E',0],['F',1],['G',1],['A',0],['B',0],['C',1],['D',1]],
    5:[['F',0],['G',0],['A',0],['B',-1],['C',0],['D',0],['E',0]],
    6:[['F',1],['G',1],['A',1],['B',0],['C',1],['D',1],['E',1]],
    7:[['G',0],['A',0],['B',0],['C',0],['D',0],['E',0],['F',1]],
    8:[['A',-1],['B',-1],['C',-1],['D',-1],['E',-1],['F',0],['G',0]],
    9:[['A',0],['B',0],['C',1],['D',0],['E',0],['F',1],['G',1]],
    10:[['B',-1],['C',0],['D',0],['E',-1],['F',0],['G',0],['A',0]],
    11:[['B',0],['C',1],['D',1],['E',0],['F',1],['G',1],['A',1]]
  };
  var TONIC_LETTER = {0:'C',1:'C',2:'D',3:'E',4:'E',5:'F',6:'F',7:'G',8:'G',9:'A',10:'B',11:'B'};
  var KEY_NAME = ['C','C\u266f','D','E\u266d','E','F','F\u266f','G','G\u266f','A','B\u266d','B'];
  /* jpFun 的调号写法：音名 + 八度 */
  var KEY_JPFUN = ['C4','C#4','D4','Eb4','E4','F4','F#4','G4','G#4','A4','Bb4','B4'];

  /* ============================ 口琴布局 ============================
     半音阶口琴（带变音键 / 滑键）：
       不按键 = 自然音；深 = 按住变音键升半音；半 = 半压变音键降半音
     Solo    = 12 孔独奏布局（135 吹 2467 吸）
     Richter = 10 孔里希特布局                                          */
  var LAYOUTS = {
    solo: {
      label: '12 孔 Solo（135 吹 2467 吸）',
      holes: 12,
      list: [
        {h:1,  blow:0,  draw:2},
        {h:2,  blow:4,  draw:5},
        {h:3,  blow:7,  draw:9},
        {h:4,  blow:12, draw:11},
        {h:5,  blow:16, draw:14},
        {h:6,  blow:19, draw:17},
        {h:7,  blow:24, draw:21},
        {h:8,  blow:28, draw:23},
        {h:9,  blow:31, draw:26},
        {h:10, blow:36, draw:29},
        {h:11, blow:40, draw:33},
        {h:12, blow:43, draw:35}
      ]
    },
    richter: {
      label: '10 孔里希特（Richter）',
      holes: 10,
      list: [
        {h:1,  blow:0,  draw:2},
        {h:2,  blow:4,  draw:7},
        {h:3,  blow:7,  draw:11},
        {h:4,  blow:12, draw:14},
        {h:5,  blow:16, draw:17},
        {h:6,  blow:19, draw:21},
        {h:7,  blow:24, draw:23},
        {h:8,  blow:28, draw:26},
        {h:9,  blow:31, draw:29},
        {h:10, blow:36, draw:33}
      ]
    }
  };
  var MODE_TAG = {plain:'', deep:'深', half:'半'};

  /* ============================ 记谱解析 ============================ */
  function parseScore(text){
    var lines = String(text || '').split('\r').join('').split('\n');
    var rows = [];
    for(var li=0; li<lines.length; li++){
      var s = lines[li].split('（').join('(').split('）').join(')').trim();
      if(!s) continue;
      var row = []; var i = 0;
      while(i < s.length){
        var c = s.charAt(i);
        if(c === ' '){ row.push({type:'space'}); i++; continue; }
        if(c === '('){
          i++; var g = [];
          while(i < s.length && s.charAt(i) !== ')'){
            var n = readNote(s, i);
            if(n.note){ g.push(n.note); i = n.next; } else i++;
          }
          i++;
          row.push({type:'group', notes:g, paren:true});
          continue;
        }
        if(c === ')'){ i++; continue; }
        var n2 = readNote(s, i);
        if(n2.note){ row.push({type:'note', notes:[n2.note], paren:false}); i = n2.next; }
        else i++;
      }
      rows.push(row);
    }
    return rows;
  }

  function readNote(s, i){
    var j = i, acc = '';
    while(j < s.length && (s.charAt(j) === '#' || s.charAt(j) === 'b')){ acc += s.charAt(j); j++; }
    if(j < s.length && s.charAt(j) >= '1' && s.charAt(j) <= '7'){
      var digit = +s.charAt(j); j++;
      var oct = 0, dash = 0, dot = false, us = 0, abs = 0;
      while(j < s.length){
        var ch = s.charAt(j);
        if(ch === '.'){ dot = true; j++; }
        else if(ch === "'" || ch === '\u00b7'){ oct++; j++; }
        else if(ch === ','){ oct--; j++; }
        else if(ch === '-'){ dash++; j++; }
        else if(ch === '_'){ us++; j++; }
        else if(ch === '@'){
          var k = j + 1, t = '';
          while(k < s.length && (s.charAt(k) === '.' || (s.charAt(k) >= '0' && s.charAt(k) <= '9'))){ t += s.charAt(k); k++; }
          if(t){ abs = parseFloat(t); j = k; } else j++;
        }
        else break;
      }
      var f = Math.pow(0.5, us);
      return {note:{digit:digit, acc:acc, oct:oct, dash:dash, dot:dot, f:f, abs:abs, rest:false}, next:j};
    }
    if(j < s.length && s.charAt(j) === '0'){
      j++;
      var dash2 = 0, dot2 = false, us2 = 0, abs2 = 0;
      while(j < s.length){
        var c2 = s.charAt(j);
        if(c2 === '.'){ dot2 = true; j++; }
        else if(c2 === '-'){ dash2++; j++; }
        else if(c2 === '_'){ us2++; j++; }
        else if(c2 === '@'){
          var k2 = j + 1, t2 = '';
          while(k2 < s.length && (s.charAt(k2) === '.' || (s.charAt(k2) >= '0' && s.charAt(k2) <= '9'))){ t2 += s.charAt(k2); k2++; }
          if(t2){ abs2 = parseFloat(t2); j = k2; } else j++;
        }
        else break;
      }
      var f2 = Math.pow(0.5, us2);
      return {note:{digit:0, acc:'', oct:0, dash:dash2, dot:dot2, f:f2, abs:abs2, rest:true}, next:j};
    }
    return {note:null, next:j};
  }

  /* 展开成扁平音符表：dur 单位为四分音符（QN），与旧站 buildFlat 一致 */
  function flattenNotes(rows, parenBeats){
    var out = []; var beat = 0;
    for(var li=0; li<rows.length; li++){
      var row = rows[li];
      for(var ci=0; ci<row.length; ci++){
        var cell = row[ci];
        if(cell.type === 'space') continue;
        for(var ni=0; ni<cell.notes.length; ni++){
          var n = cell.notes[ni];
          var dur = (cell.paren ? parenBeats : 1) * (n.f || 1);
          if(n.abs) dur = n.abs;
          if(n.dot) dur *= 1.5;
          if(n.dash) dur += n.dash;
          out.push({
            digit:n.digit, acc:n.acc, oct:n.oct, rest:n.rest,
            dur:dur, beat:beat, row:li, paren:!!cell.paren,
            groupFirst:!!(cell.paren && ni === 0),
            groupLast:!!(cell.paren && ni === cell.notes.length - 1)
          });
          beat += dur;
        }
      }
    }
    return out;
  }

  /* ============================ 音名与口琴指法 ============================ */
  function notePitch(n, tonicPc, octShift){
    if(n.rest) return null;
    var semi = MAJ[n.digit];
    if(n.acc === '#') semi++;
    if(n.acc === 'b') semi--;
    return 60 + tonicPc + semi + n.oct * 12 + octShift * 12;
  }
  function accOffset(n){ return n.acc === '#' ? 1 : (n.acc === 'b' ? -1 : 0); }
  function accMark(v){
    if(v === 0) return '';
    if(v === 1) return '\u266f';
    if(v === -1) return '\u266d';
    if(v === 2) return '\ud834\udd2a';
    if(v === -2) return '\ud834\udd2b';
    return v > 0 ? '\u266f'.repeat(v) : '\u266d'.repeat(-v);
  }
  function noteOctave(n, tonicPc){
    var scale = SCALE_LETTERS[tonicPc];
    var letter = scale[n.digit-1][0];
    var L = 'CDEFGAB'.indexOf(letter), T = 'CDEFGAB'.indexOf(TONIC_LETTER[tonicPc]);
    var steps = (L === T) ? 0 : (L < T ? 1 : 0);
    return 4 + steps + n.oct;
  }
  function noteWritten(n, tonicPc){
    if(n.rest) return '—';
    var pair = SCALE_LETTERS[tonicPc][n.digit-1];
    return pair[0] + accMark(pair[1] + accOffset(n)) + noteOctave(n, tonicPc);
  }
  function noteSpelled(n, tonicPc, octShift){
    if(n.rest) return '—';
    var pair = SCALE_LETTERS[tonicPc][n.digit-1];
    var total = pair[1] + accOffset(n);
    var oct = noteOctave(n, tonicPc);
    if(total === 2 || total === -2){
      var midi = notePitch(n, tonicPc, octShift);
      var pc = ((midi % 12) + 12) % 12;
      return spellPc(pc, tonicPc) + oct;
    }
    return pair[0] + accMark(total) + oct;
  }
  function soundingName(midi){
    if(midi == null) return '';
    var pc = ((midi % 12) + 12) % 12;
    return PC_NAME[pc] + (Math.floor(midi/12)-1);
  }
  function splitSpelling(name){
    var m = /^([A-G])(\u266f|\u266d)?/.exec(name || '');
    return m ? {letter:m[1], acc:m[2] || ''} : {letter:'', acc:''};
  }
  function scaleName(harmPc, pc){
    var scale = SCALE_LETTERS[harmPc] || SCALE_LETTERS[0];
    for(var i=0; i<scale.length; i++){
      if((((LETTER_PC[scale[i][0]] + scale[i][1]) % 12) + 12) % 12 === pc) return scale[i][0] + accMark(scale[i][1]);
    }
    var BASE = ['C','D','E','F','G','A','B'];
    for(var j=0; j<BASE.length; j++) if(LETTER_PC[BASE[j]] === pc) return BASE[j];
    for(var k=0; k<BASE.length; k++) if((LETTER_PC[BASE[k]]+1)%12 === pc) return BASE[k] + '\u266f';
    for(var l=0; l<BASE.length; l++) if((LETTER_PC[BASE[l]]+11)%12 === pc) return BASE[l] + '\u266d';
    return PC_NAME[pc];
  }
  var CHROMATIC = [
    ['C'], ['C\u266f','D\u266d'], ['D'], ['D\u266f','E\u266d'], ['E'], ['F'],
    ['F\u266f','G\u266d'], ['G'], ['G\u266f','A\u266d'], ['A'], ['A\u266f','B\u266d'], ['B']
  ];
  function pcSpellings(pc){ return CHROMATIC[((pc % 12) + 12) % 12]; }
  function fingering(midi, harmPc, sameKey, layoutKey, targetName){
    if(midi == null) return null;
    var L = LAYOUTS[layoutKey] || LAYOUTS.solo;
    var root = 60 + harmPc;
    var shifts = sameKey ? [0,-12,12] : [0];
    var tgt = splitSpelling(targetName);
    var modeRank = tgt.acc === '\u266f' ? {plain:0, deep:1, half:2}
               : tgt.acc === '\u266d' ? {half:0, plain:1, deep:2}
               : {plain:0, half:1, deep:2};
    var cands = [];
    for(var i=0; i<L.list.length; i++){
      var hole = L.list[i];
      for(var t=0; t<2; t++){
        var type = t === 0 ? 'blow' : 'draw';
        var cn = type === 'blow' ? '吹' : '吸';
        for(var s=0; s<shifts.length; s++){
          var sh = shifts[s];
          var natural = root + hole[type] + sh;
          var natPc = ((natural % 12) + 12) % 12;
          var names = {plain:pcSpellings(natPc), deep:pcSpellings(natPc+1), half:pcSpellings(natPc-1)};
          var hits = {plain:natural === midi, deep:natural + 1 === midi, half:natural - 1 === midi};
          var modes = ['plain','deep','half'];
          for(var mi=0; mi<modes.length; mi++){
            var mode = modes[mi];
            if(!hits[mode]) continue;
            var match = names[mode].some(function(nm){ return nm === tgt.letter + tgt.acc; }) ? 0 : 1;
            cands.push({type:cn, hole:hole.h, mode:mode, match:match, rank:modeRank[mode], sh:Math.abs(sh), o:hole[type]});
          }
        }
      }
    }
    if(!cands.length) return {type:'—', hole:null, mode:'none', warn:true};
    cands.sort(function(a,b){
      return a.match - b.match || a.rank - b.rank || a.sh - b.sh || a.o - b.o || a.hole - b.hole;
    });
    var c = cands[0];
    return {type:c.type, hole:c.hole, mode:c.mode, warn:false};
  }
  function fingLabel(fg){
    if(!fg || !fg.hole) return '—';
    return (MODE_TAG[fg.mode] || '') + fg.type + fg.hole;
  }
  function fingCell(fg){
    if(!fg || !fg.hole) return '—';
    return fg.type + fg.hole;
  }
  function spellPc(pc, tonicPc){
    var scale = SCALE_LETTERS[tonicPc] || SCALE_LETTERS[0];
    var naturals = scale.filter(function(x){ return x[1] === 0; });
    for(var i=0; i<naturals.length; i++) if(LETTER_PC[naturals[i][0]] === pc) return naturals[i][0];
    for(var j=0; j<naturals.length; j++) if((LETTER_PC[naturals[j][0]]+1)%12 === pc) return naturals[j][0] + '\u266f';
    for(var k=0; k<naturals.length; k++) if((LETTER_PC[naturals[k][0]]+11)%12 === pc) return naturals[k][0] + '\u266d';
    return PC_NAME[pc];
  }
  function pitchName(midi, tonicPc){
    var pc = ((midi % 12) + 12) % 12, oct = Math.floor(midi/12)-1;
    return spellPc(pc, tonicPc) + oct;
  }

  /* ============================ 时值分解 ============================
     jpFun 的时值代数：
       减时线 /  每级减半；附点 . ×1.5、双附点 .. ×1.75；
       增时线 -  独占 1 QN 并延续前音。
     目标时值 t（单位 QN）拆成：主音（带减时线 / 附点）+ 若干增时线。
     单位取 1/64 QN，避免浮点误差。                                */
  var UNIT = 64;
  var NOTE_CANDS = [
    {u:64, div:0, dots:0}, {u:96, div:0, dots:1}, {u:112, div:0, dots:2},
    {u:32, div:1, dots:0}, {u:48, div:1, dots:1}, {u:56, div:1, dots:2},
    {u:16, div:2, dots:0}, {u:24, div:2, dots:1}, {u:28, div:2, dots:2},
    {u:8,  div:3, dots:0}, {u:12, div:3, dots:1}, {u:14, div:3, dots:2},
    {u:4,  div:4, dots:0}, {u:6,  div:4, dots:1}, {u:7,  div:4, dots:2}
  ];
  var DASH_CANDS = NOTE_CANDS;
  function seqLess(a, b){
    for(var i=0; i<Math.min(a.length, b.length); i++){
      if(a[i].idx !== b[i].idx) return a[i].idx < b[i].idx;
    }
    return a.length < b.length;
  }
  function makeDashSolver(){
    var memo = {};
    function solve(rest){
      if(rest === 0) return [];
      if(memo[rest]) return memo[rest];
      var best = null;
      for(var i=0; i<DASH_CANDS.length; i++){
        var c = DASH_CANDS[i];
        if(c.u > rest) continue;
        var tail = solve(rest - c.u);
        if(!tail) continue;
        var seq = [{u:c.u, div:c.div, dots:c.dots, idx:i}].concat(tail);
        if(!best || seq.length < best.length || (seq.length === best.length && seqLess(seq, best))) best = seq;
      }
      memo[rest] = best;
      return best;
    }
    return solve;
  }
  /* 返回 {div, dots, dashes:[{div,dots}]}；无法精确表示时回退为最接近的分解 */
  function decomposeDuration(dur){
    var u = Math.round(dur * UNIT);
    if(!(u > 0)) return {div:0, dots:0, dashes:[], exact:true};
    var solve = makeDashSolver();
    var best = null;
    for(var i=0; i<NOTE_CANDS.length; i++){
      var c = NOTE_CANDS[i];
      if(c.u > u) continue;
      var dashes = solve(u - c.u);
      if(!dashes) continue;
      var pieces = 1 + dashes.length;
      var complexity = c.div * 2 + c.dots;
      var cand = {note:c, dashes:dashes, pieces:pieces, complexity:complexity};
      if(!best
        || cand.pieces < best.pieces
        || (cand.pieces === best.pieces && cand.complexity < best.complexity)
        || (cand.pieces === best.pieces && cand.complexity === best.complexity && c.u > best.note.u)){
        best = cand;
      }
    }
    if(!best) return {div:0, dots:0, dashes:[], exact:false};
    return {
      div:best.note.div, dots:best.note.dots,
      dashes:best.dashes.map(function(d){ return {div:d.div, dots:d.dots}; }),
      exact:true
    };
  }
  function suffixOf(part){
    var s = '';
    for(var i=0; i<part.div; i++) s += '/';
    for(var j=0; j<part.dots; j++) s += '.';
    return s;
  }

  /* ============================ 宽度估算 ============================
     用来自动挑「每行几小节」：jpFun 的歌词槽会按文字宽度占位，
     行太宽就会被压缩，标注会挤在一起。                          */
  var LYRIC_PX = 15.84;
  function textWidth(s){
    var w = 0;
    for(var i=0; i<s.length; i++){
      var c = s.charCodeAt(i);
      w += (c > 0x2e80) ? LYRIC_PX : LYRIC_PX * 0.56;
    }
    return w;
  }
  function slotWidth(name, fing){
    return Math.max(textWidth(name), textWidth(fing), 14) + 5;
  }
  /* 一行（若干小节）大概多宽，用来定页宽 */
  function rowWidth(flat, barsPerRow){
    var widest = 0;
    var cur = 0, prevBar = -1, prevRow = -1;
    for(var i=0; i<flat.length; i++){
      var row = Math.floor(flat[i].bar / barsPerRow);
      if(row !== prevRow){
        if(prevRow >= 0 && cur > widest) widest = cur;
        prevRow = row; prevBar = -1; cur = 0;
      }
      if(flat[i].bar !== prevBar){ cur += 10; prevBar = flat[i].bar; }
      cur += slotWidth(flat[i].named, flat[i].fingCell);
    }
    if(cur > widest) widest = cur;
    return widest;
  }

  /* ============================ raw → jpFun DSL ============================
     输出的 jpFun 源码里：
       · 音符与小节线在 @voice(...) 内，小节线画在满拍处；
       · 歌词槽依次对应「音符 / 休止 / 增时线」，@voice 的多个歌词参数
         就是与音符自动对齐的多行标注（音名行、指法行）；
       · 每行末尾用 @br() 换行（对应旧站的「每行几小节」）。          */
  function octaveMarks(oct){
    var s = '';
    for(var i=0; i<oct; i++) s += "'";
    for(var j=0; j<-oct; j++) s += ',';
    return s;
  }
  function lyricToken(s){
    /* 花括号把多字并成一个槽位；歌词分词按空格 / 非 ASCII 字符切 */
    if(!s) return '@';
    return '{' + s + '}';
  }
  /* 指法用紧凑写法「吹3」，深 / 半靠粗体 / 斜体区分（渲染后可再上色） */
  function fingToken(fg){
    if(!fg || !fg.hole) return '?';
    var cell = fg.type + fg.hole;
    if(fg.mode === 'deep') return '**' + cell + '**';
    if(fg.mode === 'half') return '*' + cell + '*';
    return cell;
  }
  function toJpfun(song, opts){
    opts = opts || {};
    var keyPc = (opts.keyPc == null) ? (song.key || 0) : opts.keyPc;
    var parenBeats = opts.parenBeats || 0.5;
    var bpm = opts.bpm || song.bpm || 90;
    var time = String(song.time || '4/4').split(' ').join('');
    if(!/^[2-9]\/[2-9]$/.test(time)) time = '4/4';
    var bpb = parseInt(time, 10) || 4;
    var pageWidth = opts.pageWidth || 780;
    var harmPc = (opts.harmPc == null) ? (song.harm === 'key' ? keyPc : 0) : opts.harmPc;
    var sameKey = (opts.sameKey == null) ? (song.harm === 'key') : !!opts.sameKey;
    var layout = opts.layout || 'solo';
    var octShift = opts.octShift || 0;
    var rows = opts.rows || ['name', 'fing'];
    var raw = (opts.raw == null) ? (song.raw || '') : opts.raw;

    var parsed = parseScore(raw);
    var flat = flattenNotes(parsed, parenBeats);

    /* 每个音的音名、指法、绝对音高 */
    for(var i=0; i<flat.length; i++){
      var n = flat[i];
      var midi = notePitch(n, keyPc, octShift);
      var named = noteSpelled(n, keyPc, octShift);
      if(octShift) named = pitchName(midi, keyPc);
      var written = noteWritten(n, keyPc);
      var fg = fingering(midi, harmPc, sameKey, layout, named);
      n.midi = midi;
      n.named = named;
      n.written = written;
      n.sounding = soundingName(midi);
      n.fg = fg;
      n.fingLabel = fingLabel(fg);
      n.fingCell = fingCell(fg);
    }

    /* 小节与行：按累计拍数划分，小节线落在满拍处 */
    for(var k=0; k<flat.length; k++){
      flat[k].bar = Math.floor(flat[k].beat / bpb + 1e-9);
    }
    var barCount = flat.length ? flat[flat.length-1].bar + 1 : 0;

    var barsOpt = (opts.barsPerRow == null || opts.barsPerRow === 'auto')
      ? 'auto' : Math.max(1, parseInt(opts.barsPerRow, 10) || 1);
    var barsPerRow = barsOpt === 'auto'
      ? autoBarsPerRow(flat, bpb, pageWidth)
      : barsOpt;
    for(var k2=0; k2<flat.length; k2++){
      flat[k2].row = Math.floor(flat[k2].bar / barsPerRow);
    }
    var rowCount = flat.length ? flat[flat.length-1].row + 1 : 0;
    /* 页宽：至少 minPageWidth，装得下最宽的一行 */
    var minPageWidth = opts.minPageWidth || 780;
    var need = rowWidth(flat, barsPerRow) + 82;
    if(pageWidth < need) pageWidth = Math.ceil(need);

    /* 谱面主体 */
    var out = [];
    function push(s){ out.push(s); }
    push('@page(' + pageWidth + ',0) ');
    push('@key(' + KEY_JPFUN[keyPc] + ') ');
    push('@meter(' + bpb + ',4) ');
    push('@tempo(' + bpm + ') ');
    push('@voice({');

    var lyricName = [];
    var lyricFing = [];
    for(var j=0; j<flat.length; j++){
      var nt = flat[j];
      if(j > 0 && nt.bar !== flat[j-1].bar) push(' |');
      var token = nt.rest ? '0' : (nt.acc || '') + nt.digit + octaveMarks(nt.oct);
      var dec = decomposeDuration(nt.dur);
      nt.decomposed = dec;
      nt.exact = dec.exact;
      push(' ' + token + suffixOf(dec));
      /* 槽位顺序 = 音符 → 增时线 → 增时线 ……（与 jpFun 的槽位规则一致） */
      lyricName.push(nt.rest ? '·' : nt.named);
      lyricFing.push(nt.rest ? '·' : fingToken(nt.fg));
      for(var d=0; d<dec.dashes.length; d++){
        push(' -' + suffixOf(dec.dashes[d]));
        /* 增时线也占一个歌词槽：延续同一音名与同一指法 */
        lyricName.push(nt.rest ? '·' : nt.named);
        lyricFing.push(nt.rest ? '·' : fingToken(nt.fg));
      }
      /* 行末换行 */
      if(j < flat.length - 1 && nt.row !== flat[j+1].row) push(' @br()');
    }
    push(' }');

    if(rows.indexOf('name') >= 0) push(', ""');
    else push(', ""');
    var lyricArgs = [];
    if(rows.indexOf('name') >= 0) lyricArgs.push('"' + lyricName.map(lyricToken).join(' ') + '"');
    if(rows.indexOf('fing') >= 0) lyricArgs.push('"' + lyricFing.map(lyricToken).join(' ') + '"');
    push(lyricArgs.length ? ', ' + lyricArgs.join(', ') : '');
    push(')');

    return {
      source: out.join(''),
      notes: flat,
      keyPc: keyPc,
      time: time,
      bpb: bpb,
      bpm: bpm,
      pageWidth: pageWidth,
      barsPerRow: barsPerRow,
      rowCount: rowCount,
      barCount: barCount,
      totalBeats: flat.length ? flat[flat.length-1].beat + flat[flat.length-1].dur : 0
    };
  }

  /* 自动挑每行小节数：让最宽的一行塞进版心宽度 */
  function autoBarsPerRow(flat, bpb, pageWidth){
    var content = pageWidth - 80;
    var widths = [];
    for(var i=0; i<flat.length; i++){
      widths.push(slotWidth(flat[i].named, flat[i].fingLabel));
    }
    var best = 1;
    for(var n=1; n<=16; n++){
      var cur = 0, prevBar = -1, prevRow = -1, ok = true;
      for(var j=0; j<flat.length; j++){
        var row = Math.floor(flat[j].bar / n);
        if(row !== prevRow){
          if(prevRow >= 0) cur += 10;        /* 行末的小节线 */
          prevRow = row; prevBar = -1; cur = 0;
        }
        if(flat[j].bar !== prevBar){ cur += 10; prevBar = flat[j].bar; }
        cur += widths[j];
        if(cur > content){ ok = false; break; }
      }
      if(ok) best = n; else break;
    }
    return best;
  }

  global.HarmonicaConvert = {
    parseScore: parseScore,
    flattenNotes: flattenNotes,
    toJpfun: toJpfun,
    decomposeDuration: decomposeDuration,
    notePitch: notePitch,
    noteSpelled: noteSpelled,
    noteWritten: noteWritten,
    soundingName: soundingName,
    fingering: fingering,
    fingLabel: fingLabel,
    fingCell: fingCell,
    spellPc: spellPc,
    pitchName: pitchName,
    scaleName: scaleName,
    textWidth: textWidth,
    KEY_NAME: KEY_NAME,
    KEY_JPFUN: KEY_JPFUN,
    LAYOUTS: LAYOUTS,
    MAJ: MAJ
  };
})(typeof window !== 'undefined' ? window : globalThis);
