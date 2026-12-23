/* 13周年庆数据看板 · 渲染层（js/main.js）
   版式与交互与 v2 单文件版完全一致；数据来自 js/data.js 装配的 BI 爬虫 JSON。
   以 <script type="module"> 引入：顶层 await 先取数，再按原流程一次性建板。 */
/* ══════════════════════════════════════════════════════════
       * ① 数据层：全部来自 BI 爬虫 JSON（js/data.js 装配，每 10 分钟更新）
       * ══════════════════════════════════════════════════════════ */
      const DATA = await loadDashboardData();
      const CAMPAIGN = DATA.campaign;
      const STORES = DATA.stores;
      const CHANNELS = DATA.channels;
      const STAFF = DATA.staff;
      /* ── 水球五段站位的门店顺序（2026-11-13 需求：九星店已不在 BI 门店表里）──
         站位槽位固定为：右上 → 右中 → 右下 → 左上 → 左下，于是映射成
           神华(右上) 包百(右中) 校园(右下) | 医院(左上) 青东(左下)。
         用户点名要「左边放医院和青东、右边放剩下三个店」，所以顺序不是按完成率
         排的，改顺序只需动这个数组（位置 0~2 = 右列从上到下，3~4 = 左列从上到下）。
         ⚠ 只作用于中央 Hero 的弧段与左右框；左栏两栏列表仍走 MODEL.stores 原始
           顺序（两栏逐行对齐是 10-16 的需求），所以不能改 CONFIG.order。
         HERO 只提供"站位 → 门店名"，取数一律按名字回查当拍模型，避免心跳重建
         后对象引用过期。 */
      const HERO_ORDER = ["神华店", "包百店", "校园店", "三级医院", "青东店"];
      const HERO = (() => {
        const out = HERO_ORDER.map((n) => STORES.find((s) => s.name === n)).filter(Boolean);
        // 兜底：BI 改名/新增导致名字对不上时，未入列的门店补到末尾，不会整块消失
        STORES.forEach((s) => {
          if (!out.includes(s)) out.push(s);
        });
        return out;
      })();
      /* 站位 i 上的门店（按名字回查指定模型，取最新数值） */
      const heroEntry = (i, m) =>
        (m.stores.find((s) => s.name === HERO[i].name)) || HERO[i];
      /* 按站位顺序排好的门店数组（弧段 / 左右框的数据源） */
      const heroEntries = (m) => HERO.map((s, i) => heroEntry(i, m));

/* ══════════════════════════════════════════════════════════
       * ② 工具（沿用「进度水球」的几何与缓动套路）
       * ══════════════════════════════════════════════════════════ */
      const SVGNS = "http://www.w3.org/2000/svg";
      const $ = (id) => document.getElementById(id);
      /* 防呆（2026-10-14）：曾经因根目录还留着一份旧版页面（没有新加的元素），
         JS 取到 null 直接赋值 → 抛错 → 整个看板渲染中断变成空白页。
         凡写字到 DOM 一律走 setTxt / .? 判空，缺元素只跳过该处，不再拖垮整页。 */
      const setTxt = (id, txt) => {
        const el = $(id);
        if (el) el.textContent = txt;
      };
      /* 写 HTML 片段的空值安全版（判空同上，避免缺元素时整页崩） */
      const setHTML = (id, html) => {
        const el = $(id);
        if (el) el.innerHTML = html;
      };
      const ANIM = !/[?&]static=1/.test(location.search);
      if (!ANIM) document.documentElement.classList.add("noanim");
      /* 数据心跳：间隔与初始拍（调试参数） */
      const HB_MS = (() => {
        const m = /[?&]hbms=(\d+)/.exec(location.search);
        return m ? Math.max(1000, +m[1]) : 498000;
      })();
      const norm = (a) => ((a % 360) + 360) % 360;
      const easeOut = (t) => 1 - Math.pow(1 - t, 3);
      const lerp = (a, b, t) => a + (b - a) * t;
      const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
      /* 金额一律 2 位小数（2026-10-13 需求：与 BI 报表取出来的数据一致）。
         fmt2 输出带千分位的两位小数（21.35 / 8,888.00），fmtW 用于「万」口径、
         fmtY 用于「元」口径，只差单位后缀。 */
      const fmt2 = (v) =>
        (Number(v) || 0).toLocaleString("zh-CN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
      const fmtW = fmt2;
      const fmtY = fmt2;
      const fmtI = (v) => Math.round(v).toLocaleString("zh-CN");
      /* 金额自适应单位：≥1 万走「X.XX万」，不足 1 万直接显示「X,XXX元」
         （市场小组的「今日业绩」BI 里给的是元，小额时显示 0.00万 会看不出数） */
      const fmtMoney = (v) => (v >= 1e4 ? fmtW(v / 1e4) + "万" : fmtY(v) + "元");
      function polar(cx, cy, r, deg) {
        const a = (deg * Math.PI) / 180;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      }
      function arcPath(cx, cy, r, a0, a1) {
        const [x0, y0] = polar(cx, cy, r, a0);
        /* 2026-10-30 修 bug：原来判据是 norm(a1-a0) > 180，而 norm 对 360 取模，
           角差一超过 360° 就被回绕成余数，整条弧塌掉（初诊完成率 136.17% 时
           环图变空就是这个原因）。这里改用原始角差判断，并把整圈封顶在 359.99°
           —— SVG 单条 A 指令画不出 360°，起终点重合会直接什么都不画。 */
        const span = Math.min(Math.max(a1 - a0, 0), 359.99);
        const [x1, y1] = polar(cx, cy, r, a0 + span);
        const large = span > 180 ? 1 : 0;
        return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
      }
      /* 方向感知弧线（水球组件原版）：dir=-1 时必须走逆时针短弧，
         否则左侧三段会画成 320°+ 的大弧叠满整圈（v2 首版踩过的坑） */
      function arcPathDir(r, a0, a1, dir) {
        const [x0, y0] = polar(H.CX, H.CY, r, a0);
        const [x1, y1] = polar(H.CX, H.CY, r, a1);
        const delta = dir > 0 ? norm(a1 - a0) : norm(a0 - a1); // 沿绘制方向的角距
        const large = delta > 180 ? 1 : 0;
        const sweep = dir > 0 ? 1 : 0;
        return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
      }
      const p2 = (n) => String(n).padStart(2, "0");
      /* 心跳刷新用的补间：tween(dur, fn) 逐帧回调，tweenNum 数字滚动 */
      function tween(dur, fn, done) {
        const t0 = performance.now();
        (function f(now) {
          const k = easeOut(clamp((now - t0) / dur, 0, 1));
          fn(k);
          if (k < 1) requestAnimationFrame(f);
          else done && done();
        })(t0);
      }
      function tweenNum(el, from, to, fmt, dur = 900) {
        tween(dur, (k) => (el.textContent = fmt(lerp(from, to, k))));
      }

      /* ══════════════════════════════════════════════════════════
       * ③ 舞台等比缩放
       * ══════════════════════════════════════════════════════════ */
      const stage = $("stage");
      let SCALE = 1;
      function syncStage() {
        SCALE = Math.min(innerWidth / 1920, innerHeight / 1080);
        stage.style.setProperty("--s", SCALE);
      }
      syncStage();
      addEventListener("resize", syncStage);

            /* ══════════════════════════════════════════════════════════
       * ④ 数据派生（真实 BI 数据，不再随机模拟；心跳=重新抓取 JSON）
       * ══════════════════════════════════════════════════════════ */
      const T = CAMPAIGN.today,
        D = CAMPAIGN.monthDays;
      /* 活动窗口的真实日期（data.js 由 BI「天数」列 + 今天反推）：X 轴 / tooltip / 标题都用它，
         活动跨月时页面自动跟着走，不再写死月份。 */
      const DAYS = CAMPAIGN.days || [];
      const mdAt = (i) => DAYS[i] || { m: CAMPAIGN.month, d: i + 1 };
      const dayLabel = (i) => `${mdAt(i).m}/${mdAt(i).d}`;
      const dayFull = (i) => `${mdAt(i).m}月${mdAt(i).d}日`;
      const campMonth = `${CAMPAIGN.year}年${CAMPAIGN.month}月`;
      /* 头部副标题 #subTitle 已于 2026-10-30 按需求整块删除，
         这里改成判空安全的 setTxt —— 直接 $("subTitle").textContent 会在元素缺失时抛错，
         把整个 module 渲染打断成白屏（副标题之外还有 heroTitle 踩过同样的坑）。 */
      setTxt("subTitle", `13周年庆数据看板 · ${campMonth}`);
      /* heroTitle 元素已于 2026-10-15 按需求删除（标题改为只留顶部副标题），
         这里必须走判空安全的 setTxt —— 直接 $("heroTitle").textContent 会在
         元素缺失时抛错，把整个 module 渲染打断成白屏（历史上踩过一次）。 */
      setTxt("heroTitle", `${campMonth} · 门店业绩达成`);
      /* 底部折线面板头的「X月1日 – X月31日 · 万元」tag 已于 2026-10-18 按需求删除，
         这里不再写它（元素已移除，硬写会抛错打断整个渲染）。 */
      const totalBase = DATA.totals.totalBase;
      const totalRev = DATA.totals.totalRev;
      const totalInitBase = DATA.totals.totalInitBase;
      const totalInit = DATA.totals.totalInit;
      /* SPRINT_K / sprintOf（冲刺目标 = 基础 × 1.18）已于 2026-10-16 停用：
         「业绩进度」面板的条形改为直接表示完成率，页面不再有冲刺目标口径。
         系数仍保留在 data.js 的 CONFIG.sprintK，需要时可恢复。 */
      const actualOf = (s) => s.actual;
      const initActualOf = (s) => s.initActual;
      const dailyByStore = DATA.daily.byId;
      const dailyAll = DATA.daily.all;
      /* 每天在 daily.json 里到底有没有数据（2026-10-20 新增）。
         没抓到的日子数组里也是 0，跟「当天确实 0 业绩」分不开 —— 10-19 就是这样
         被画成一条 0 的平线。这里留一份存在性，tooltip 显示「暂无数据」、
         缺失的那天在零线上画个空心点。心跳时随模型一起替换。 */
      let HAS = (DATA.daily.has || []).slice();

      const KPI = DATA.kpi;
      /* 当前生效的数据模型（首次 = 刚抓到的 JSON；5 分钟心跳后会整体替换） */
      let MODEL = DATA.model;
      /* 底部更新时间 = BI 爬虫写入 JSON 的 updated_at（7 张表里最新的一个）。
         2026-10-18 需求：文案改为「数据更新于 … · 每5分钟自动刷新」，
         位置从底部居中挪到原来「数据来源」所在的右下角。
         2026-11-25 需求：去掉「· 每5分钟自动刷新」后缀，只留时间戳。
         .foot-updated 本来就是 right 定位，文案变短后自动贴到右下角，
         不需要额外补对齐样式。 */
      const setFoot = (t) =>
        ($("footUpdated").textContent = "数据更新于 " + (t || "--"));
      setFoot(DATA.updatedAt);

/* ══════════════════════════════════════════════════════════
       * ⑤ KPI 行：环形 + 数字滚动 + 渠道 chip
       * ══════════════════════════════════════════════════════════ */
      function buildRing(svg, pct, color) {
        if (!svg) return () => {};
        const CX = 38,
          CY = 38,
          R = 29,
          ST = 7;
        svg.innerHTML = "";
        const mk = (tag, attrs) => {
          const el = document.createElementNS(SVGNS, tag);
          for (const k in attrs) el.setAttribute(k, attrs[k]);
          svg.appendChild(el);
          return el;
        };
        mk("path", {
          d: arcPath(CX, CY, R, 135, 405),
          fill: "none",
          stroke: "rgba(255,255,255,0.12)",
          "stroke-width": ST,
          "stroke-linecap": "round",
        });
        const prog = mk("path", {
          fill: "none",
          stroke: color,
          "stroke-width": ST,
          "stroke-linecap": "round",
          filter: "url(#tGlow)",
        });
        const dot = mk("circle", { r: 3, fill: "#fff" });
        const txt = mk("text", {
          x: CX,
          y: CY + 5,
          "text-anchor": "middle",
          class: "ring-txt",
        });
        return (p) => {
          /* 2026-10-30 修 bug（初诊完成率 136% 时环图变空）：
             几何角度必须按 100% 封顶。轨道只有 270°，270°×133.33% = 360° 是临界点，
             超过后角差越过整圈、弧线回绕塌成一小段；文字仍显示真实值（如 136.17%）。 */
          const pf = Math.min(Math.max(p, 0), 100);
          if (p < 0.5) {
            prog.setAttribute("d", "");
            dot.setAttribute("r", 0);
          } else {
            prog.setAttribute(
              "d",
              arcPath(CX, CY, R, 135, 135 + (270 * pf) / 100),
            );
            const [x, y] = polar(CX, CY, R, 135 + (270 * pf) / 100);
            dot.setAttribute("cx", x.toFixed(2));
            dot.setAttribute("cy", y.toFixed(2));
            dot.setAttribute("r", 3);
          }
          txt.textContent = p.toFixed(2) + "%";
        };
      }
      const drawRT = buildRing($("rTime"), KPI.timePct, "#e8c25f");
      /* 「累计初诊」卡的初诊完成率圆环（#rInit）：2026-10-16 拆卡时一度移除，
         同日需求要求加回 —— 卡宽已从 194 放到 252，76px 圆环放得下。 */
      const drawRI = buildRing($("rInit"), KPI.initPct, "#e8c25f");
      /* 时间进度卡：大字位显示「第 X 天」，下一行小字「共 X 天」（2026-10-14 需求）
         2026-10-15：第/天用小字号、天数数字用大字号并加强发光，突出数字本身。
         2026-11-02：T（第几天）与 D（共几天）都改为 BI「门店数据」的「天数 / 总天数」列，
         百分比环改吃 BI 的「时间进度」列 —— 三个数不再各自推算，跟 BI 页面完全一致。 */
      const daysHTML = (n) =>
        `<i class="kd-t">第</i><b class="kd-n">${Math.round(n)}</b><i class="kd-t">天</i>`;
      setTxt("vDaysTotal", `共 ${D} 天`);
      /* 累计初诊卡：2026-10-16 起小字行只留「基础 X 人」，
         「客单 xxx 元」搬去独立的「平均单体」卡（见下面的 vAvgTicket）。
         2026-10-30 需求：文案「基础」改为「目标」（与卡内圆环的口径叫法统一）。 */
      setTxt("subInit", `初诊目标：${fmtI(totalInitBase)} 人`);
      /* 平均单体（2026-10-16 新增卡）= 六个店业绩之和 ÷ 六个店初诊之和 = KPI.avgTicket（元），
         与「累计初诊」完全同源（data.js 汇总）。
         小字行 2026-10-19 改为「今日单体」= 今日业绩 ÷ 今日初诊（同样按元算），
         今日初诊为 0 时无法相除，显示「—」。
         2026-10-30 需求：金额后面补「元」单位（与上方大数字的单位一致）。 */
      const todayTicketHTML = (k) =>
        k.todayInit
          ? `今日单体：${fmtY((k.todayRev * 1e4) / k.todayInit)} 元`
          : "今日单体：—";
      setTxt("vAvgTicket", fmtY(KPI.avgTicket));
      setTxt("subAvgTicket", todayTicketHTML(KPI));

      /* ── 顶部 chip：两种口径
         channel：X人 · 目标 Y人 ／ 今日 N · 完成率 R%（条形 = 完成率）
         group  ：X人 · 总业绩 Y万 ／ 今日 N（条形恒为 0%，见下） */
      /* 2026-11-30 需求：市场一组 / 二组改成与「市场」渠道 chip 完全同构 ——
         上行「X人 · 目标 Y人」，下行「今日 N · 完成率 R%」。
         小组的目标 / 完成率取 BI「市场各小组数据」的「初诊目标 / 初诊完成率」，
         实测 一组 603 + 二组 750 = 市场表「总目标」1,353，口径与渠道 chip 一致。
         原先小组 chip 上行是「X人 · 总业绩 Y万」，这次不再出现（业绩看「更多」明细）。 */
      const chipLine1 = (c) =>
        c.kind === "group"
          ? `<b>${fmtI(c.cum)}</b>人 · 目标 <b>${fmtI(c.initTarget || 0)}</b>人`
          : `<b>${fmtI(c.cum)}</b>人 · 目标 <b>${fmtI(c.target)}</b>人`;
      /* 小组 chip 的小字行：2026-11-30 起与渠道 chip 统一成「今日 N · 完成率 R%」，
         完成率取 BI 的「初诊完成率」（百分数，null = BI 没这列 / 值空 → 显示「—」）。
         2026-10-30 曾因小组 chip 比渠道 chip 窄、挤到 12px 仍被截断而改回「今日初诊：N 人」；
         这次两行文案已与渠道 chip 同构，靠 fitChipLine() 自动缩放兜住宽度。
         数字仍挂 .cv-n（字号继承父级），整行缩放时一起缩。 */
      const chipLine2 = (c) => {
        const rate = c.kind === "group" ? c.initRate : c.rate;
        const rateTxt =
          rate == null || isNaN(rate) ? "—" : Number(rate).toFixed(2) + "%";
        return `今日 <b class="cv-n">${fmtI(c.today)}</b> · 完成率 ${rateTxt}`;
      };
      /* 小组 chip 的条（2026-10-16 需求）：黄线填充改为 0%（原先恒为 100% 通长黄线）；
         渠道 chip 仍按完成率填充。小组本身没有可比的完成率口径，黄线会误导。
         2026-11-30 更新：BI 新增「初诊完成率」后小组终于有了自己的完成率口径，
         条形改按它填充 —— 这就是小组完成率的唯一展示位置（文字行不再写百分比）。 */
      const chipBarW = (c) =>
        c.kind === "group"
          ? Math.round(clamp(c.initRate || 0, 0, 100))
          : Math.round(clamp(c.rate, 0, 100));
      const chipHTML = (c) => `<div class="chip chip-${c.kind}">
            <div class="chip-name"><span class="dot" style="background:${c.color}"></span>${c.name}</div>
            <div class="chip-val">${chipLine1(c)}</div>
            <div class="chip-bar"><i data-w="${chipBarW(c)}"></i></div>
            <div class="chip-val" style="line-height:18px">${chipLine2(c)}</div>
          </div>`;

      /* 2026-10-30 需求：渠道 chip 小字行「今日 19 · 完成率 125.57%」比 chip 宽，
         原来被 .chip-val 的 ellipsis 截成「125.5…」，完成率看不全。
         这里按「字数越多、字号越小」自动适配：以 14px 为基准，整行超出可用宽度时
         等比缩小（下限 10px，仍放不下才截断），保证两个完成率都能完整显示。
         注意：.chip-val 里加粗的数字用 .cv-n（font:inherit），否则它固定字号会撑破行。
         2026-11-30：小组 chip 小字行变长（多了完成率）后暴露一个老问题 ——
         scrollWidth / clientWidth 都是取整值，内容 131.4px 放进 131px 时两者都读成
         131，循环判定「放得下」，实际却截成了「0.00…」。改成用 Range 量真实
         文字宽度（亚像素），超了才缩，不会再误判。 */
      const CHIP_FS_BASE = 14;
      const CHIP_FS_MIN = 10;
      let chipRefs = [];
      function fitChipLine(el) {
        if (!el) return;
        el.style.fontSize = "";
        if (!el.clientWidth) return; // 还没布局（隐藏/宽度为 0）时不要盲缩
        /* ⚠ 量纲必须统一（2026-11-30 修的根源 bug）：
           大屏用 transform: scale() 把 1920 舞台缩放适配当前窗口，此时
           Range.getBoundingClientRect() 返回的是「缩放后」的视觉宽度（如 141×0.73=103），
           而 el.clientWidth 永远是未缩放的布局宽度（131）—— 两者直接比较，
           明明超宽的文字会被判定成「放得下」，于是不缩、直接被 ellipsis 截成「0…」。
           这里按元素自身的缩放比把视觉宽度还原成布局宽度后再比较。 */
        const textW = () => {
          const r = document.createRange();
          r.selectNodeContents(el);
          const w = r.getBoundingClientRect().width;
          const rectW = el.getBoundingClientRect().width;
          const scale = el.clientWidth ? rectW / el.clientWidth : 1;
          return scale > 0 && Math.abs(scale - 1) > 0.001 ? w / scale : w;
        };
        for (let i = 0; i < 10; i++) {
          /* 留 2px 余量：Range 量到的是字形前进宽度，不含行尾右侧留白，
             贴边（如 130.9 放进 131）时浏览器仍会吐省略号吃掉最后一位。 */
          const avail = el.clientWidth - 2;
          const need = textW();
          if (need <= avail) break;
          const fsNow = parseFloat(getComputedStyle(el).fontSize) || CHIP_FS_BASE;
          let next = Math.floor(fsNow * (avail / need) * 10) / 10;
          /* 比例算下来没变小（剩余差不到 0.1px）时强推一档，否则会停在贴边状态 */
          if (next >= fsNow) next = Math.floor((fsNow - 0.2) * 10) / 10;
          next = Math.max(CHIP_FS_MIN, next);
          if (next >= fsNow) break;
          el.style.fontSize = next + "px";
          if (next <= CHIP_FS_MIN) break;
        }
      }
      /* 2026-11-30：小组 chip 上行文案变长（「0人 · 目标 603人」），两行都可能超宽，
         所以上行也走同一套缩放（放得下时是空操作，不会改变字号）。 */
      const fitChips = () =>
        chipRefs.forEach((chips) =>
          chips.forEach((ref) => {
            fitChipLine(ref.line1);
            fitChipLine(ref.line2);
          }),
        );

      function renderChips(m) {
        const cards = m.channelCards || [];
        chipRefs = cards.map((card) => {
          const box = $(card.target);
          if (!box) return [];
          box.innerHTML = card.items.map(chipHTML).join("");
          return [...box.children].map((el) => ({
            line1: el.querySelectorAll(".chip-val")[0],
            bar: el.querySelector(".chip-bar i"),
            line2: el.querySelectorAll(".chip-val")[1],
          }));
        });
        fitChips();
      }
      renderChips(MODEL);
      // 字体晚到会改变行宽：等字体就绪再量一次（浏览器不支持则忽略）
      if (document.fonts && document.fonts.ready)
        document.fonts.ready.then(() => fitChips()).catch(() => {});

      /* ══ 「更多」明细弹窗（2026-10-14 需求）══
         网电卡 → 网电数据 + 老带新数据；市场卡 → 市场数据 + 市场各小组数据。
         表格渲染用 MODEL.tables（每次心跳随模型整体替换 → 打开时永远是最新值）。 */
      const fmtCell = (v) => {
        if (v === "" || v == null) return "—";
        const n = +v;
        return isNaN(n)
          ? String(v)
          : n.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
      };
      /* 金额口径列（2026-10-28 用户要求）：弹窗里所有业绩 / 单体都要两位小数。
         原先走 fmtCell 的 maximumFractionDigits: 2 —— 那是「最多两位」，
         36,285.9 就只显示一位、15,000 连小数点都没有，同一列上下不齐。
         改成 minimumFractionDigits: 2，固定两位：36,285.90 / 15,000.00。
         命中列：初诊业绩 / 复诊业绩 / 再消费业绩(一年内) / 总业绩 / 今日业绩 / 平均单体。
         人数、目标、完成率（另走 fmtRate）不受影响，仍是整数口径。 */
      const isMoneyCol = (c) => /业绩|单体/.test(c);
      const fmtMoneyFixed = (v) => {
        if (v === "" || v == null) return "—";
        const n = +v;
        return isNaN(n)
          ? String(v)
          : n.toLocaleString("zh-CN", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            });
      };
      /* ── 弹窗表格的显示加工（2026-10-15 用户要求）──
         ① 两字门店名（医院 / 合计）中间补一个全角空格「　」，与「神华店」等
            三字名等宽 —— 首字贴左、末字与三字名的末字对齐；
         ② 表头去掉 BI 的「_总和」后缀：今日到诊_总和 → 今日到诊；
         ③ 「完成率」列统一按百分比显示、保留 2 位小数。
            ⚠ 各表口径不统一：web / market 是 0.316 这种小数，而 referral 的
            门店行却是 51.32 这种百分数（合计行又回到 0.416），
            所以按数值大小自动判别，不能一律 ×100。 */
      const storeNameFix = (s) => (s.length === 2 ? `${s[0]}　${s[1]}` : s);
      /* ④ 表头改名（2026-10-23 用户要求）：BI 的「市场各小组数据」把这列叫「其他业绩」，
         但口径就是「市场数据」表的「再消费业绩(一年内)」——实测两张表该列合计都是
         109,953.07，完全相等。同一个弹窗上下两张表叫法不一致容易误读，统一显示。
         注：目前只有 groups 表有这个列名，其他表不受影响。 */
      const HEAD_RENAME = { "其他业绩": "再消费业绩(一年内)" };
      const headText = (c) => {
        const base = c.replace(/_总和/g, "");
        return HEAD_RENAME[base] || base;
      };
      const isRateCol = (c) => /完成率/.test(c);
      const fmtRate = (v, col, key) => {
        if (v === "" || v == null) return "—";
        const n = +v;
        if (isNaN(n)) return String(v);
        /* 2026-11-30：小组的「初诊完成率」BI 给的是 0~1 小数（界面 0.0000），
           和门店/市场表同口径。原来统一用「≤1 才 ×100」判断，一旦某组超额
           （1.161 = 116.1%）就会被当成百分数显示成 1.16%。这列已知是小数口径，
           改成「≤10 一律 ×100」：116.1% → 1.161 正确放大；万一 BI 真给了 116.1
           （>10）则原样显示，不会放大 100 倍。
           2026-12-23：市场数据 / 网电数据的「总完成率」也是同一套 0~1 小数口径，
           超额时 n>1（如 1.4157 = 141.57%、1.011 = 101.10%）同样会被误判成
           「已是百分数」而显示成 1.42% / 1.01%。这两张表按小数口径处理，
           与初诊完成率同规则（≤10 一律 ×100）。
           老带新数据除外：它的门店行 BI 直接给 31.58 这种百分数，合计行才是小数，
           继续沿用「≤1 才 ×100」的原判别。 */
        if (key === "market" || key === "web" || /初诊.*完成率/.test(col || "")) {
          return `${(n <= 10 ? n * 100 : n).toFixed(2)}%`;
        }
        return `${(n <= 1 ? n * 100 : n).toFixed(2)}%`;
      };
      /* 2026-11-30 需求：BI「市场各小组数据」新增「初诊目标 / 初诊完成率」，
         位置要求是「初诊目标 → 到诊人数 → 初诊完成率」，其余列顺序不变。
         只在 groups 这张表重排；BI 若还没出这两列（旧数据 / 抓取未更新）就原样输出，
         不会因为列缺失把整张表弄乱。 */
      const GROUPS_COL_ORDER = ["初诊目标", "到诊人数", "初诊完成率"];
      const orderCols = (rawCols, key) => {
        const cols = rawCols || [];
        if (key !== "groups") return cols;
        if (!GROUPS_COL_ORDER.every((c) => cols.includes(c))) return cols;
        const head = cols.slice(0, 1); // 首列「所属部门」永远留在最左
        const rest = cols.slice(1).filter((c) => !GROUPS_COL_ORDER.includes(c));
        return [...head, ...GROUPS_COL_ORDER, ...rest];
      };
      const tableHTML = (raw, key) => {
        const cols = orderCols(raw && raw.columns, key);
        const rows = (raw && raw.rows) || [];
        if (!cols.length || !rows.length) return `<p class="more-empty">暂无数据</p>`;
        const head = cols.map((c) => `<th>${headText(c)}</th>`).join("");
        const body = rows
          .map((r) => {
            const tds = cols
              .map((c, i) => {
                if (i === 0) {
                  const v0 = r[c];
                  const nm = v0 == null || v0 === "" ? "—" : String(v0).trim();
                  return `<td>${storeNameFix(nm)}</td>`;
                }
                const cell = isMoneyCol(c) ? fmtMoneyFixed(r[c]) : fmtCell(r[c]);
                return `<td class="num">${isRateCol(c) ? fmtRate(r[c], c, key) : cell}</td>`;
              })
              .join("");
            return `<tr>${tds}</tr>`;
          })
          .join("");
        /* 2026-11-13 需求：网电 / 市场弹窗的「门店」列居中显示。
           加 sm-table 只作用于这两类表（tableHTML 只服务 openMore 的 secs 分支），
           不动 .more-table 的通用首列左对齐 —— 「激励排名」的 inc-table 靠 rowspan
           合并周次，第 2/3 行的首格是「激励项目」，不能跟着居中。 */
        return `<table class="more-table sm-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
      };
      const moreMask = $("moreMask");
      /* html 优先：给了就直接当弹窗正文（「激励排名」这类自绘表格用），
         否则按 secs 拼成「小标题 + 原始表」的多段结构（网电/市场明细用）。
         boxClass（2026-10-27）：「激励排名」弹窗要左右两栏，得比默认 960px 更宽，
         这里给 .modal-box 挂一个类；其它弹窗不传 → 自动摘掉，互不影响。
         2026-11-30：表格列变多后市场弹窗也走宽版（mkt-box），见 CSS。 */
      const openMore = (title, secs, html, boxClass) => {
        $("moreTitle").textContent = title;
        const box = document.querySelector("#moreMask .modal-box");
        if (box) {
          box.classList.toggle("inc-box", boxClass === "inc-box");
          box.classList.toggle("mkt-box", boxClass === "mkt-box");
        }
        $("moreBody").innerHTML =
          html != null
            ? html
            : secs
                .map(
                  (s) =>
                    `<div class="more-sec-title">${s.title}</div>` +
                    tableHTML(MODEL.tables && MODEL.tables[s.key], s.key),
                )
                .join("");
        moreMask.hidden = false;
      };
      const closeMore = () => {
        moreMask.hidden = true;
      };
      $("moreClose").addEventListener("click", closeMore);
      moreMask.addEventListener("click", (e) => {
        if (e.target === moreMask) closeMore(); // 点遮罩空白处关闭
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeMore();
      });
      $("moreWeb").addEventListener("click", () =>
        openMore("网电 / 老带新明细", [
          { title: "网电数据", key: "web" },
          { title: "老带新数据", key: "referral" },
        ]),
      );
      $("moreMkt").addEventListener("click", () =>
        openMore(
          "市场 / 各小组明细",
          [
            { title: "市场数据", key: "market" },
            { title: "市场各小组数据", key: "groups" },
          ],
          null,
          "mkt-box",
        ),
      );
      /* ── 「激励排名」弹窗（2026-10-26 需求）──
         数据是 BI 周排名表并出来的（data.js 的 buildIncentive），
         一张表按周分组、周内固定三段：健康顾问完成率 / 健康顾问单体 / 机构周业绩，
         每段铺开当周全部门店/人员并带名次（2026-12-07 起）。
         周次列用 rowspan 合并，与原型一致。 */
      /* 值的格式化：pct 在 data.js 里已经统一成百分数（小数口径 ×100），这里只补符号；
         money 是元，走全局的两位小数格式。 */
      const incValue = (v, kind) =>
        kind === "money" ? fmtY(v) : `${Number(v).toFixed(2)}%`;
      /* 右栏：每周激励榜（BI 周排名表并出来的，见 data.js 的 buildIncentive）
         2026-12-07 用户需求：不再「每周每项只留第 1 名」——
         健康顾问完成率 / 健康顾问单体把当周全部咨询（15 人）按「排名」1..15 铺开，
         机构周业绩把全部门店铺开，并加一列「排名」；行多了右栏自己出滚动条
         （.inc-col-r > .inc-scroll 的 max-height，表头 position:sticky 一直贴顶）。
         周次仍只到「已经开始」的周（data.js 的 started 过滤，没动）。 */
      const incentiveWeeklyHTML = () => {
        const inc = (MODEL && MODEL.incentive) || {};
        const weeks = inc.weeks || [];
        if (!weeks.length)
          return `<p class="more-empty">暂无数据 —— BI 的周排名表还没取到（门店数据-完成率排名 / 咨询数据-完成率排名），等下一次数据刷新后再看。</p>`;
        const body = weeks
          .map((w) => {
            const blocks = (w.blocks || []).filter((b) => b && b.label);
            /* 周次格的 rowspan 必须等于本周实际渲染的行数：块里没人（整周全 0）
               也占 1 个占位行，与下面的渲染一一对应，否则合并会错位。 */
            const rowCount = blocks.reduce(
              (n, b) => n + Math.max(1, (b.rows || []).length),
              0,
            );
            let weekCellDone = false;
            return blocks
              .map((b) => {
                const list = (b.rows || []).length ? b.rows : [null];
                /* 行类名带指标 key（consult / ticket / store），CSS 据此给「机构周业绩」
                   整行压暗、给前两行的「激励项目」留亮色（2026-10-27 需求）；
                   blk 标记每个指标块的首行（CSS 加一条亮分隔线，15 行铺开才看出换项目）。 */
                return list
                  .map((r, i) => {
                    let weekCell = "";
                    if (!weekCellDone) {
                      /* 周次格里再包一层 span：一周现在 30+ 行，往下滚动时这个
                         span 用 position:sticky 贴住表头，始终知道在看第几周。 */
                      weekCell = `<td class="wk" rowspan="${rowCount}"><span class="wk-i">${w.week}</span></td>`;
                      weekCellDone = true;
                    }
                    /* 激励项目合并整块（2026-12-07 用户要求）：15 行只写一次项目名，
                       rowspan 到块尾，表格看着齐；span 同样吸顶，滚下去还知道在看哪一项。 */
                    const itemCell =
                      i === 0
                        ? `<td class="item" rowspan="${list.length}"><span class="it-i">${b.label}</span></td>`
                        : "";
                    const rankCell = r
                      ? `<td class="rk${r.rank === 1 ? " top" : ""}">${r.rank}</td>`
                      : `<td class="rk"></td>`;
                    const whoCell = r ? `<td class="who">${r.who}</td>` : `<td class="who"></td>`;
                    const valCell = r
                      ? `<td class="num">${incValue(r.value, b.kind)}</td>`
                      : `<td class="num"></td>`;
                    /* 行类名 r{名次}（2026-12-07 第二次需求）：与左栏「每日业绩完成率」
                       同一套配色 —— 名次 1 的整行金色，2 名以后整行压成白灰（--text-sub）。
                       CSS 用 tbody tr:not(.r1) td 覆盖各单格颜色，见 style.css。 */
                    const rowCls = `inc-r inc-${b.key || "x"}${i === 0 ? " blk" : ""}${
                      r ? ` r${r.rank}` : ""
                    }`;
                    return `<tr class="${rowCls}">${weekCell}${itemCell}${rankCell}${whoCell}${valCell}</tr>`;
                  })
                  .join("");
              })
              .join("");
          })
          .join("");
        return `<table class="more-table inc-table">
          <thead><tr><th>周次</th><th>激励项目</th><th>排名</th><th>激励对象</th><th>详细数据</th></tr></thead>
          <tbody>${body}</tbody></table>`;
      };
      /* 左栏：每日业绩完成率榜（2026-10-27 需求；2026-12-02 改为全部门店）
         BI「门店每日数据」新增「业绩目标 / 业绩完成率」两列后，把每天的完成率
         按门店全部列出（名次 1..N），按日期从今天往前排（降序）。历史日用每日表的原生值；
         今日行改用门店表的实时「今日业绩」并重算完成率 —— 口径见 data.js 的
         buildDailyTop2，与外面曲线图完全同源（总额、目标、完成率都对得上） */
      const dailyTop2HTML = () => {
        const dt = (MODEL && MODEL.dailyTop2) || {};
        const days = dt.rows || [];
        if (!days.length)
          return `<p class="more-empty">暂无数据 —— BI「门店每日数据」还没取到「业绩目标 / 业绩完成率」两列，等下一次数据刷新（每天 02:00 抓一次）后再看。</p>`;
        /* 2026-11-30 需求：这一天还没有实际数据时（实收 = 0 且完成率 = 0，
           典型是活动还没开始 / BI 当天还没结算），只显示「时间」，
           门店 / 排名 / 业绩目标 / 实收金额 / 业绩完成率 全留空 ——
           不把「0.00 / 0.00%」当成当天真实成绩展示。有任意一个数 > 0 就整行铺开。 */
        const dayCell = (d, span) =>
          `<td class="dt-day"${span ? ` rowspan="${span}"` : ""}>${d.date}${
            d.today ? `<span class="dt-tag">今日 · 实时</span>` : ""
          }</td>`;
        const body = days
          .map((d) => {
            const hasData = (d.items || []).some(
              (it) => Number(it.actual) > 0 || Number(it.pct) > 0,
            );
            if (!hasData)
              return `<tr class="dt-nodata">${dayCell(d, 1)}<td></td><td></td><td></td><td></td><td></td></tr>`;
            return d.items
              .map((it, i) => {
                /* 日期列 rowspan 合并（同一天的所有门店共用一格） */
                const day = i === 0 ? dayCell(d, d.items.length) : "";
                /* 实收金额（2026-10-27 用户要求）：走 fmtY 固定两位小数 + 千分位，
                   与 BI 报表里的显示完全一致（4,800 → 4,800.00）；目标仍是整数。 */
                /* 行类名 dt-r{名次}：CSS 据此把「第 1 名」以外的整行压成 .dt-rank 同色 */
                return `<tr class="dt-r${it.rank}">${day}<td class="dt-store">${it.name}</td><td class="dt-rank r${it.rank}">第${it.rank}名</td><td class="num">${fmtCell(it.target)}</td><td class="num">${fmtY(it.actual)}</td><td class="num dt-pct">${Number(it.pct).toFixed(2)}%</td></tr>`;
              })
              .join("");
          })
          .join("");
        return `<table class="more-table dt-table">
          <thead><tr><th>时间</th><th>门店</th><th>排名</th><th>业绩目标</th><th>实收金额</th><th>业绩完成率</th></tr></thead>
          <tbody>${body}</tbody></table>`;
      };
      /* 弹窗正文：左 = 每日完成率前两名（新），右 = 每周激励榜（原有）
         ⚠ 左栏必须带 inc-col-l（CSS 里靠它把滚动区绝对定位，右栏定弹窗高度），
         右栏 inc-col-r 是普通流，决定弹窗总高。 */
      const incentiveHTML = () => `<div class="inc-wrap">
          <div class="inc-col inc-col-l">
            <div class="inc-hd">每日业绩完成率</div>
            <div class="inc-scroll">${dailyTop2HTML()}</div>
          </div>
          <div class="inc-col inc-col-r">
            <div class="inc-hd">每周激励排名</div>
            <div class="inc-scroll">${incentiveWeeklyHTML()}</div>
          </div>
        </div>`;
      const incBtn = $("btnIncentive");
      if (incBtn)
        incBtn.addEventListener("click", () =>
          openMore("激励排名", null, incentiveHTML(), "inc-box"),
        );
      function updateChips(m) {
        (m.channelCards || []).forEach((card, ci) => {
          card.items.forEach((c, i) => {
            const ref = chipRefs[ci] && chipRefs[ci][i];
            if (!ref) return;
            ref.line1.innerHTML = chipLine1(c);
            ref.line2.innerHTML = chipLine2(c);
            if (ref.bar) ref.bar.style.width = chipBarW(c) + "%";
          });
        });
        fitChips(); // 内容变了要重新按字数适配字号（心跳每 5 分钟走一次）
      }

      /* ══════════════════════════════════════════════════════════
       * ⑥ 中央 Hero：移植「门店业绩水球看板」
       * ══════════════════════════════════════════════════════════ */
      const H = {
        CX: 450,
        CY: 320,
        R_RING: 233,
        R_BALL: 178,
        /* 标签纵向半径（2026-11-13）：原来 280 是按「6 段」的段中心角算 y 的。
           改成 5 段后段中心角变成 288°/0°/72°（sin 最大 0.951），沿用 280 会把
           最上面那个框顶到 -5%、最下面那个框压到 107%（掉出 SVG 模块 38px）。
           收窄到 258：最上 8.7%、最下 93.3%，与改动前的最上 9.2% / 最下 92.8%
           几乎重合，框不会顶出模块。只影响标签 y，环半径与弧段不受影响。 */
        R_LABEL: 258,
        /* 5 段均分：360/5 = 72° */
        SEG_SPAN: 72,
        SEG_GAP: 2,
        STROKE: 30,
        VB_Y: 24,
        VB_W: 900,
        VB_H: 580,
      };
      /* 5 段（2026-11-13 需求：去掉九星店后圆环重新均分五份）：
         右三 右上(神华) / 右中(包百) / 右下(校园)，左二 左上(医院) / 左下(青东)。
         段 = [start, start+SPAN]，段心 = start + SPAN/2：
           右上 252→324 心 288（y 8.7%）、右中 324→36 心 0（y 51%）、
           右下 36→108 心 72（y 93.3%）、左上 180→252 心 216（y 24.9%）、
           左下 108→180 心 144（y 77.2%）。
         5 个 4° 缺口均匀落在 252/324/36/108/180，整圈严格均分、且关于横轴
         （过圆心的水平线）镜像对称 —— 右列 3 个框因此上下对称（8.7 / 51 / 93.3）。
         2026-12-05 需求：原来左二是 mirror 模式（右侧顺时针涨、左侧逆时针涨），
         5 段涨的方向不统一。改成和右侧完全一致：所有段都从「自己这条轨道的
         逆时针端 = start+gap」起涨、顺时针方向增长，白点永远落在顺时针那一头。
         于是左上的涨向 = 182 → 向右上方（9 点 → 10 点），左下的涨向 =
         110 → 向右上方（7 点 → 8 点），与右侧三段同向、整圈读起来是一个
         顺时针的流向。dir 只影响涨的方向，段位/缺口/标签都不动。
         ⚠ 段数必须与 HERO.length 一致（data.js 的 maxSegments 已同步改成 5）。 */
      const SEGMENTS = [
        { slot: "right-top", start: 252, dir: 1 },
        { slot: "right-mid", start: 324, dir: 1 },
        { slot: "right-bottom", start: 36, dir: 1 },
        { slot: "left-top", start: 180, dir: 1 },
        { slot: "left-bottom", start: 108, dir: 1 },
      ];
      const trackRange = (seg) => ({
        a0: seg.start + H.SEG_GAP,
        a1: seg.start + H.SEG_SPAN - H.SEG_GAP,
      });
      function progressRange(seg, pct) {
        const t = trackRange(seg);
        const len = ((H.SEG_SPAN - 2 * H.SEG_GAP) * clamp(pct, 0, 100)) / 100;
        const a0 = seg.dir > 0 ? t.a0 : t.a1;
        return { a0, a1: a0 + seg.dir * len, dir: seg.dir };
      }

      const heroMod = $("heroMod");
      const gTracks = $("hTracks"),
        gProgress = $("hProgress"),
        gDots = $("hDots"),
        gHits = $("hHits");
      const progPaths = [],
        endDots = [],
        hitPaths = [],
        labels = [];
      const U = () => heroMod.clientWidth / H.VB_W; // 800/900 = 0.8889
      function syncUnit() {
        heroMod.style.setProperty("--u", U() + "px");
      }
      syncUnit();
      addEventListener("resize", syncUnit);

      SEGMENTS.slice(0, HERO.length).forEach((seg, i) => {
        const t = trackRange(seg),
          s = HERO[i];
        const mkP = (parent, attrs) => {
          const el = document.createElementNS(SVGNS, "path");
          for (const k in attrs) el.setAttribute(k, attrs[k]);
          parent.appendChild(el);
          return el;
        };
        mkP(gTracks, {
          d: arcPath(H.CX, H.CY, H.R_RING, t.a0, t.a1),
          stroke: "rgba(255,255,255,0.12)",
        });
        progPaths[i] = mkP(gProgress, { stroke: s.color });
        const c = document.createElementNS(SVGNS, "circle");
        c.setAttribute("r", 0);
        c.setAttribute("fill", "#fff");
        c.setAttribute("filter", "url(#hGlow)");
        gDots.appendChild(c);
        endDots[i] = c;
        hitPaths[i] = mkP(gHits, {
          d: arcPath(H.CX, H.CY, H.R_RING, t.a0, t.a1),
        });
      });

      function drawProgress(i, pct) {
        if (pct < 0.5) {
          progPaths[i].setAttribute("d", "");
          endDots[i].setAttribute("r", 0);
          return;
        }
        const rg = progressRange(SEGMENTS[i], pct);
        progPaths[i].setAttribute(
          "d",
          arcPathDir(H.R_RING, rg.a0, rg.a1, rg.dir),
        );
        const [x, y] = polar(H.CX, H.CY, H.R_RING, rg.a1);
        endDots[i].setAttribute("cx", x.toFixed(2));
        endDots[i].setAttribute("cy", y.toFixed(2));
        endDots[i].setAttribute("r", (H.STROKE / 2) * 0.75);
      }

      /* 水球波浪：波形/幅度回到最初 v2 单文件版（2026-10-19 需求）
         WL=160、wave1 amp 10、wave2 amp 13 且低 9px —— 与 13周年庆数据看板-v2.html 一致，
         这样波纹密度和起伏幅度都与初始界面相同；只保留现在的配色。
         （之前为了做「宽水带」把波长拉到 330、振幅拉到 22，纹路变粗变平，
           用户要求改回最初那版的波纹。） */
      const WL = 160,
        WAVE_W = H.R_BALL * 2 + WL * 2 + 120;
      const wave1 = $("hWave1"),
        wave2 = $("hWave2");
      function wavePath(level, amp) {
        const x0 = H.CX - WAVE_W / 2;
        let d = `M ${x0} ${level.toFixed(2)}`,
          x = x0;
        while (x < x0 + WAVE_W) {
          d +=
            ` Q ${x + WL * 0.25} ${level - amp}, ${x + WL * 0.5} ${level}` +
            ` Q ${x + WL * 0.75} ${level + amp}, ${x + WL} ${level}`;
          x += WL;
        }
        return (
          d +
          ` L ${x0 + WAVE_W} ${H.CY + H.R_BALL + 60} L ${x0} ${H.CY + H.R_BALL + 60} Z`
        );
      }
      function drawWaves(pct) {
        const ballTop = H.CY - H.R_BALL;
        let lv = H.CY + H.R_BALL - (2 * H.R_BALL * clamp(pct, 0, 100)) / 100;
        /* 满球特例（2026-10-27 用户反馈：完成率 117.78% 了，水球还没满）：
           按 lv 公式，100% 时水面正好压在球顶，可浪是上下摆动的 ——
           主体浪 wave1 在 lv+13 处、振幅 10，最低点 lv+23 已经掉到球顶以下，
           于是球顶中间露出一小块深红缺口，看着像没灌满。
           完成率 ≥100% 时把水面整体再抬 30（> 13+10+余量），让两层浪的最低点
           都高于球顶，整颗球就是满的；渐变是 userSpaceOnUse，抬水位不改配色。
           ⚠ 30 不能随便减小：wave1 最低点 = lv+13+10，要 ≤ ballTop。 */
        if (clamp(pct, 0, 100) >= 100) lv = ballTop - 30;
        /* 浅色后层浪在水面上、深色主体浪压在它下方 13px（2026-10-19 三次调整）
           v2 原参数是 wave1=lv / wave2=lv+9，两者相位相同、振幅 10 与 13，
           算下来 wave1 永远压在 wave2 上面 6~12px（同相位差值恒为 -3f-9 < 0），
           后层被完全遮死 —— 所以线上只剩一条浪。
           改成 wave2=lv（浅金，波峰高）、wave1=lv+13（深金主体），
           两层真实错开 11.5~14.5px，露出一道连续的水带；
           液体顶仍由 wave2 决定（≈lv），水位不会被虚抬。 */
        wave1.setAttribute("d", wavePath(lv + 13, 10));
        if (wave2) wave2.setAttribute("d", wavePath(lv, 13));
      }

      /* 左右门店标签：y 由段中心角算出，与弧段严格对齐且左右镜像 */
      /* 今日数据行（2026-10-14 需求）：今日初诊/今日业绩，取 BI 门店表各店实时列。
         2026-10-18 改版：第一行只放「今日数据」，字号/字距/颜色与店名一致
         （2026-10-19：去掉了冒号，与店名对齐更干净）；
         第二行另起一行放「X人 / Y万元」，加粗，字号取完成率(24u)的 2/3 = 16u；
         2026-10-20：「/」两侧加不换行空格，把人数和钱分开（用 &nbsp; 避免被折叠/断行）。
         右列的三个框由 CSS `.store-label.right .today` 改成右对齐。 */
      const todayHTML = (s) =>
        s.todayRev == null
          ? `<div class="t-line"><span class="t-lab">今日数据</span></div>
             <div class="t-line"><span class="t-val">—</span></div>`
          : `<div class="t-line"><span class="t-lab">今日数据</span></div>
             <div class="t-line"><span class="t-val">${fmtI(s.todayInit)}人&nbsp;/&nbsp;${fmt2(s.todayRev)}万元</span></div>`;
      /* 「今日数据」宽度兜底（2026-10-20）：
         .today 的真实可用宽度只有 ~128px —— 同一行前面还有色点 .dot，
         所以能用的是 128 而不是 .store-label 的内容宽 147。
         三位数人数 + 三位数业绩（999人 / 999.99万元 实测 139.6px）会超出去，
         而 .t-line 是 overflow:hidden，超了直接裁字（「元」整个看不见）。
         这里按实测文本宽等比缩字号兜底，只在超宽时生效，常态字号不变。 */
      const BASE_VAL_U = 16; // 与 CSS 里 .t-val 的 font-size 保持一致
      function fitTodayVal(el) {
        const tv = el.querySelector(".t-val");
        const line = tv && tv.closest(".t-line");
        if (!tv || !line) return;
        tv.style.fontSize = "";
        const avail = line.clientWidth;
        if (!avail) return;
        const rg = document.createRange();
        rg.selectNodeContents(tv);
        const need = rg.getBoundingClientRect().width;
        if (need > avail) {
          const ratio = (avail - 3) / need; // 留 3px 呼吸位，别把「元」顶到框边
          tv.style.fontSize = `calc(var(--u) * ${(BASE_VAL_U * ratio).toFixed(2)})`;
        }
      }
      // 字体/布局稳定后再兜一次，避免首帧测量偏差
      window.addEventListener("load", () =>
        labels.forEach((el) => el && fitTodayVal(el)),
      );
      /* 门店框的纵向微调（2026-11-13 需求：右列的神华店、校园店向中间的包百店
         靠拢）。基准 y 仍由段中心角算出，这里只叠一个按槽位给定的位移，
         单位是 viewBox 用户单位（1u≈0.889px），随模块等比缩放。
         正值 = 下移，负值 = 上移；没列出的槽位不偏移。
         ⚠ 只动标签、不动圆环：H.R_LABEL / SEGMENTS / 弧段几何一律不碰，
           否则整圈连同左列两个框会一起位移。
         右列原始框心 276 / 494 / 712（节距 218px）。累计三次调整：
           1) 22u≈19.6px  → 节距 198.5，缝隙 90.9
           2) 44.5u≈39.6px → 节距 178.5，缝隙 70.9
           3) 67u≈59.6px  → 框心 335.6 / 494.1 / 652.6，节距 158.5px，
              缝隙 50.8px（本题）
         包百店始终居中不动，上下严格对称；左列两个框位置不变。 */
      const LABEL_DY = { "right-top": 67, "right-bottom": -67 };
      HERO.forEach((s, i) => {
        const seg = SEGMENTS[i];
        const center = seg.start + H.SEG_SPAN / 2;
        const y =
          H.CY +
          H.R_LABEL * Math.sin((center * Math.PI) / 180) +
          (LABEL_DY[seg.slot] || 0);
        const side = seg.slot.startsWith("right") ? "right" : "left";
        const el = document.createElement("div");
        el.className = `store-label ${side}`;
        el.style.top = (((y - H.VB_Y) / H.VB_H) * 100).toFixed(3) + "%";
        el.innerHTML = `
          <span class="dot" style="background:${s.color};color:${s.color}"></span>
          <div class="info">
            <div class="name">${s.name}</div>
            <div class="pct">0%</div>
            <div class="bar"><i style="background:${s.color}"></i></div>
            <div class="today">${todayHTML(s)}</div>
          </div>`;
        heroMod.appendChild(el);
        fitTodayVal(el);
        labels[i] = el;
      });

      /* 主数字：宽度自动适配到「水球直径 × 73%」 */
      const hPct = $("hPct");
      const hSubVal = $("hSubVal");
      /* 水球下方数值行（2026-10-13 需求）：实收 / 目标（2026-10-30 起标签去掉了「基础」二字），
         单位万元、2 位小数。
         2026-12-03 需求：进入「隐藏金额」模式后这一行不再出现实收，只留目标金额。 */
      const hSub = $("hSub");
      let revHidden = false;
      const heroSubText = (rev, base) =>
        revHidden ? `${fmtW(base)} 万元` : `${fmtW(rev)} / ${fmtW(base)} 万元`;
      let heroRev = totalRev,
        heroBase = totalBase;
      const TARGET_W = 0.73 * 2 * H.R_BALL; // 259.9 用户单位
      function fitHeroNumber(text) {
        hPct.textContent = text;
        let fs = 84;
        for (let i = 0; i < 3; i++) {
          hPct.style.fontSize = fs + "px";
          const w = hPct.getComputedTextLength();
          if (!w) break;
          fs = clamp((fs * TARGET_W) / w, 40, 120);
        }
        hPct.style.fontSize = fs.toFixed(2) + "px";
      }
      fitHeroNumber(KPI.revPct.toFixed(2) + "%");

      /* ══════════════════════════════════════════════════════════
       * 「隐藏金额」模式（2026-12-03 需求）
       * 点右下角「数据更新于 …」（#footUpdated，已由 <div> 改成 <button>）触发：
       *   · body 挂 .hide-rev → CSS 收掉 ①KPI 今日业绩 ②业绩进度的实收 ③门店框的今日数据
       *   · 水球这里改成只显示居中的目标金额（hSub 文案 + hSubVal 数值）
       * 规则（与用户确认）：
       *   只隐藏、不切换 —— 再点一次不做任何事；
       *   不落盘、不进 URL —— 下一次 5 分钟心跳（applyModel 开头）或刷新页面就回到完整显示；
       *   外观零变化 —— 按钮不加 hover/active/focus 高亮，只多一个手型光标（见 CSS ⑭）。
       * 两行文字的 y 仍是 388 / 414，即「目标 / 1,210.00 万元」照旧落在
       * 「9.78%」正下方水平居中，不往上挪、不与大数字重叠。
       * ══════════════════════════════════════════════════════════ */
      function setRevHidden(on) {
        revHidden = !!on;
        document.body.classList.toggle("hide-rev", revHidden);
        if (hSub) hSub.textContent = revHidden ? "目标" : "实收 / 目标";
        if (hSubVal) hSubVal.textContent = heroSubText(heroRev, heroBase);
        /* 门店框「今日数据」重新显示后兜一次字号自适应：隐藏期间 clientWidth 量不到 0，
           fitTodayVal 会直接 return，字号兜底得在恢复可见后再跑一遍 */
        if (!revHidden) labels.forEach((el) => el && fitTodayVal(el));
      }
      const footBtn = $("footUpdated");
      if (footBtn) footBtn.addEventListener("click", () => setRevHidden(true));

      /* 弧段 hover tooltip */
      const arcTip = $("arcTip");
      function labelTopPx(seg) {
        const center = seg.start + H.SEG_SPAN / 2;
        const y = H.CY + (H.R_RING + 34) * Math.sin((center * Math.PI) / 180);
        const x = H.CX + (H.R_RING + 34) * Math.cos((center * Math.PI) / 180);
        return [x * U(), (y - H.VB_Y) * U()];
      }
      function tipHTML(s) {
        /* 2026-10-12 需求：弹窗精简为「剩余业绩 / 剩余日均业绩 / 剩余初诊 /
           剩余日均初诊 / 平均单体」—— 前四项是 BI 门店表原生列（data.js 直取），
           原 实收·基础 / 冲刺目标·完成 / 累计初诊·初诊完成率 三行已删除。 */
        const avgRow =
          s.avgTicket != null && s.avgTicket > 0
            ? `<div><span class="col">平均单体</span><b>${fmtY(s.avgTicket)}</b> 元</div>`
            : `<div><span class="col">平均单体</span><b>—</b></div>`;
        const remRev =
          s.remainRev != null
            ? `<div><span class="col">剩余业绩</span><b>${s.remainRev.toFixed(2)}</b> 万
              <span class="col">· 剩余日均</span><b>${
                s.remainRevDaily != null ? s.remainRevDaily.toFixed(2) : "—"
              }</b> 万</div>`
            : `<div><span class="col">剩余业绩</span><b>—</b></div>`;
        const remInit =
          s.remainInit != null
            ? `<div><span class="col">剩余初诊</span><b>${fmtI(s.remainInit)}</b> 人
              <span class="col">· 剩余日均</span><b>${
                s.remainInitDaily != null ? fmtI(s.remainInitDaily) : "—"
              }</b> 人</div>`
            : `<div><span class="col">剩余初诊</span><b>—</b></div>`;
        return `<div class="hd"><span class="dot" style="background:${s.color}"></span>${s.name}</div>
          ${remRev}
          ${remInit}
          ${avgRow}`;
      }
      /* tooltip 落位（2026-11-13 需求：神华店浮层要下移，让它覆盖水球的程度
         与右下角校园店「差不多对称」）。
         做法：上半圈的浮层翻到锚点【下方】展开（top = 锚点 + 10，transform 换成
         translate(-50%, 0)）；下半圈维持原样式（底边贴锚点，向上展开）。
         因为上下弧段的角度关于圆心水平线对称、锚点也关于 CY 对称，翻过来之后
         盒子恰好与同列下半圈的浮层关于 CY 严格镜像：神华 278.4~419.8 ↔
         校园 568.4~709.8（CY = 494.1），各盖住水球上下同样一段。
         ⚠ 只翻了右列顶部（TIP_FLIP）这一个槽：左上的「三级医院」若照此翻转，
           盒子右缘会压到中央大数字「100.07%」的左边，反而更难看，所以保持
           原来的「挂在弧段上方」。以后要让它也翻，把 slot 加进这个集合即可。
         末尾仍按「指标卡底边 + 8px」兜一次底（浮层行数不固定，没有平均单体时
         少一行、高度会变）：先落位、再量实际位置、再按差值下推，不写死。 */
      const TIP_FLIP = new Set(["right-top"]);
      function placeTip(x, y, seg) {
        const flip = TIP_FLIP.has(seg.slot);
        arcTip.style.display = "block";
        arcTip.style.left = clamp(x, 130, 670) + "px";
        arcTip.style.transform = flip
          ? "translate(-50%, 0)" // 顶边贴锚点，向下展开
          : "translate(-50%, -100%)"; // 底边贴锚点，向上展开（原样式）
        arcTip.style.top = (flip ? y + 10 : y - 10) + "px";
        const kpis = document.querySelector(".kpis");
        if (!kpis) return;
        const modTop = heroMod.getBoundingClientRect().top;
        const limit = kpis.getBoundingClientRect().bottom + 8 - modTop; // 上边缘下限（模块坐标）
        const top = parseFloat(arcTip.style.top);
        const edge = top - (flip ? 0 : arcTip.offsetHeight); // 实际上边缘
        if (limit > edge) arcTip.style.top = top + (limit - edge) + "px";
      }
      SEGMENTS.slice(0, HERO.length).forEach((seg, i) => {
        hitPaths[i].style.cursor = "pointer";
        hitPaths[i].addEventListener("mouseenter", () => {
          heroMod.classList.add("focus");
          heroMod.classList.add("dim-others");
          progPaths.forEach((p, j) =>
            p.setAttribute("opacity", j === i ? 1 : 0.28),
          );
          endDots.forEach((d, j) =>
            d.setAttribute("opacity", j === i ? 1 : 0.28),
          );
          labels.forEach((l, j) => l.classList.toggle("on", j === i));
          arcTip.innerHTML = tipHTML(heroEntry(i, MODEL));
          const [x, y] = labelTopPx(seg);
          placeTip(x, y, seg);
        });
        hitPaths[i].addEventListener("mouseleave", () => {
          heroMod.classList.remove("focus", "dim-others");
          progPaths.forEach((p) => p.setAttribute("opacity", 1));
          endDots.forEach((d) => d.setAttribute("opacity", 1));
          labels.forEach((l) => l.classList.remove("on"));
          arcTip.style.display = "none";
        });
      });

      /* ?hover=N 调试：模拟悬停第 N 段弧（截图核对 tooltip 用） */
      const hoverIdx = /[?&]hover=(\d)/.exec(location.search);
      if (hoverIdx)
        hitPaths[+hoverIdx[1]].dispatchEvent(new Event("mouseenter"));

      /* Hero 入场：弧长 / 水位 / 巨数同一进度驱动 */
      (function heroEnter() {
        if (!ANIM) {
          heroEntries(MODEL).forEach((s, i) => {
            drawProgress(i, s.revPct);
            labels[i].querySelector(".pct").textContent =
              s.revPct.toFixed(2) + "%";
            labels[i].querySelector(".bar i").style.width =
              clamp(s.revPct, 0, 100) + "%";
          });
          drawWaves(KPI.revPct);
          hPct.textContent = KPI.revPct.toFixed(2) + "%";
          hSubVal.textContent = heroSubText(totalRev, totalBase);
          return;
        }
        const DUR = 1800,
          t0 = performance.now();
        (function frame(now) {
          const k = easeOut(clamp((now - t0) / DUR, 0, 1));
          heroEntries(MODEL).forEach((s, i) => {
            drawProgress(i, s.revPct * k);
            labels[i].querySelector(".pct").textContent =
              (s.revPct * k).toFixed(2) + "%";
            labels[i].querySelector(".bar i").style.width =
              clamp(s.revPct * k, 0, 100) + "%";
          });
          drawWaves(KPI.revPct * k);
          hPct.textContent = (KPI.revPct * k).toFixed(2) + "%";
          hSubVal.textContent = heroSubText(totalRev * k, totalBase);
          if (k < 1) requestAnimationFrame(frame);
        })(t0);
      })();

      /* ══════════════════════════════════════════════════════════
       * ⑦ 左栏：门店达成 + 初诊进度（行高 flex 自适应，5 家店均分面板高度）
       *    数据全部来自 BI 门店表：初诊到诊 / 初诊目标 / 初诊完成率
       *    （2026-09-29 前这里是"复诊到店率"，用的是 CONFIG 里手填的 revisit，
       *      BI 没有这个指标；现在换成 BI 原生的初诊三件套，不再依赖手填值。）
       * ══════════════════════════════════════════════════════════ */
      /* ── 左栏两栏的排序（2026-10-26 需求）──
         业绩进度：业绩 / 完成率 / 平均单体（「目标」已按要求先隐藏，能力保留）；
         初诊进度：初诊 / 完成率（同上）。
         点按钮 = 按该指标降序重排 + 行内对应的那个数字变金色加粗
         （与默认的完成率同一套格式，其余数字保持小字灰色）。
         2026-10-26 追加需求：**打开页面就按完成率降序**（不再是门店固定顺序），
         所以 STORE_SORT_ON 初始为 true；两栏因此不再逐行对齐（旧的对齐需求作废）。 */
      const STORE_SORT = { rowsRev: "pct", rowsRevisit: "pct" };
      const STORE_SORT_ON = { rowsRev: true, rowsRevisit: true };
      /* 每个面板可选指标的取数口径 + 该指标在行内对应哪个数字（hl）：
         amount → 「实收 53.48」/「初诊 282」；target → 「/ 目标 65.00」；
         pct → 行尾百分比；avg → 行内末尾临时补一段「· 单体 3,080.10」并高亮它。
         2026-10-27 需求：**条形长度也要跟着当前指标走**（点「业绩」条形就表示业绩）。
         两种口径，跟右栏排行榜 RANK_METRIC 完全一致，避免「数字看业绩、条形还看完成率」：
           abs —— 指标本身就是百分比，直接当条长（只有完成率；>100% 封顶）
           rel —— 对比型指标，取「本列表最大值」当满条（第一名必满格）
         tag —— 右上角标签的**完整文案**（2026-10-30 加）：万元/元/人 带「单位：」前缀，
               完成率直接写「完成率」，见下面 storeTag。 */
      const STORE_METRIC = {
        rowsRev: {
          target: {
            val: (s) => s.targetBase,
            hl: "target",
            rel: (s) => s.targetBase,
            tag: "单位：万元",
          },
          amount: {
            val: (s) => s.actual,
            hl: "amount",
            rel: (s) => s.actual,
            tag: "单位：万元",
          },
          pct: { val: (s) => s.revPct, hl: "pct", abs: (s) => s.revPct, tag: "完成率" },
          avg: {
            val: (s) => s.avgTicket,
            hl: "avg",
            rel: (s) => s.avgTicket,
            tag: "单位：元",
          },
        },
        rowsRevisit: {
          target: {
            val: (s) => s.initBase,
            hl: "target",
            rel: (s) => s.initBase,
            tag: "单位：人",
          },
          amount: {
            val: (s) => initActualOf(s),
            hl: "amount",
            rel: (s) => initActualOf(s),
            tag: "单位：人",
          },
          pct: { val: (s) => s.initPct, hl: "pct", abs: (s) => s.initPct, tag: "完成率" },
        },
      };
      const storeMetric = (id) =>
        (STORE_METRIC[id] || {})[STORE_SORT[id]] || STORE_METRIC[id].pct;
      /* 面板右上角标签跟着当前指标走（2026-10-30 需求，做法对齐右栏 rankTag）：
         金额/人数要带「单位：」前缀，完成率不是计量单位、按需求直接写「完成率」
         （与右栏「… · 完成率」同一文案），所以 tag 存的是**整条文案**而不是单位名，
         前缀不能在这里统一拼 —— 否则会变成「单位：完成率」。 */
      const STORE_TAG = { rowsRev: "tagRev", rowsRevisit: "tagRevisit" };
      const storeTag = (id) => {
        const el = $(STORE_TAG[id]);
        if (el) el.textContent = storeMetric(id).tag;
      };
      /* 条形宽度（%）：list 传当前面板已排好序的门店列表，rel 口径要用它求最大值。
         完成率模式与改前完全一致（clamp(revPct,0,100)），所以默认视图看不出变化。 */
      const spBarW = (id, s, list) => {
        const mt = storeMetric(id);
        if (mt.abs) return clamp(mt.abs(s), 0, 100).toFixed(1);
        const max = Math.max(...list.map((x) => mt.rel(x)), 1e-6);
        return clamp((mt.rel(s) / max) * 100, 0, 100).toFixed(1);
      };
      /* 该面板当前应显示的门店顺序：按当前指标降序（STORE_SORT_ON 为 false 时保持原序，
         目前两个面板都是 true，留这个开关是为了以后想回到"门店固定顺序"能一键改回） */
      const storeOrder = (id, list) => {
        if (!STORE_SORT_ON[id]) return list;
        const mt = storeMetric(id);
        return [...list].sort((a, b) => mt.val(b) - mt.val(a));
      };
      /* 行内数字：命中当前指标就套 .sp-hl（金色加粗），其余原样输出 */
      const spNum = (id, key, text) =>
        storeMetric(id).hl === key ? `<b class="sp-hl">${text}</b>` : text;
      /* 行尾百分比：只有完成率是当前指标时才金色加粗 */
      const spPct = (id, pct) =>
        `<span class="sp-pct${storeMetric(id).hl === "pct" ? " on" : ""}">${pct.toFixed(2)}%</span>`;
      /* 「平均单体」是唯一没有行内位置的指标：选中时才在行尾追加「 · 单体 X」并高亮，
         其余模式下这段不出现 —— 行内文字保持原样（2026-10-26 需求）。 */
      const spAvg = (id, s) =>
        storeMetric(id).hl === "avg"
          ? ` · ${spNum(id, "avg", "单体 " + fmtY(s.avgTicket))}`
          : "";

      function renderRevRows(m, setW) {
        /* 2026-10-16 需求：
           ① 行内小字不再带「万」（面板头已写明「单位：万元」）；
           ② 条形改为直接表示正常完成率（实收 ÷ 基础 = s.revPct），
              并删掉白色的基础目标刻度 —— 原先条形是对「冲刺目标（基础×1.18）」画、
              刻度恒停在 84.7%，与右侧的完成率百分比是两个口径，容易误读，已废弃。
              副作用修正：基础为 0 的门店（如三级医院）原先 0÷0 被钳成满条，
              现在按完成率 0.00% 显示为空条，与右侧百分比一致。
           2026-10-26：行序/高亮走上面的 STORE_METRIC（点按钮排序用），
           行首加 data-name —— 心跳时据此判断行序有没有变，变了就整块重画。 */
        const id = "rowsRev";
        const list = storeOrder(id, m.stores);
        $("rowsRev").innerHTML = list
          .map(
            (s) => `<div class="sp-row" data-name="${s.name}">
              <div class="sp-l1">
                <span class="dot" style="background:${s.color}"></span>
                <span class="sp-name">${s.name}</span>
                <span class="sp-meta"><span class="sp-rev">实收 ${spNum(id, "amount", fmtW(s.actual))} / </span>目标 ${spNum(id, "target", fmtW(s.targetBase))}${spAvg(id, s)}</span>
              </div>
              <div class="sp-bar-wrap">
                <span class="sp-bar"><i data-w="${spBarW(id, s, list)}"></i></span>
              </div>
              ${spPct(id, s.revPct)}
            </div>`,
          )
          .join("");
        // setW=true：点排序按钮 / 心跳重画后直接落位（首次进入交给 entrance 统一铺开）
        storeTag(id); // 右上角单位跟随当前指标
        if (setW)
          $("rowsRev")
            .querySelectorAll("i[data-w]")
            .forEach((el) => (el.style.width = el.dataset.w + "%"));
      }
      renderRevRows(MODEL);
      /* 心跳：行序没变 → 原地更新，条形走 CSS 过渡、百分比走数字滚动；
         行序变了（排序模式下某店被反超）→ 整块重画，否则按下标写会把数字写到别人身上。 */
      function updateRevRows(m, animate) {
        const id = "rowsRev";
        const list = storeOrder(id, m.stores);
        const box = $("rowsRev");
        const sameOrder =
          box.children.length === list.length &&
          list.every((s, i) => box.children[i] && box.children[i].dataset.name === s.name);
        if (!sameOrder) {
          renderRevRows(m, true);
          beatFade(box);
          return;
        }
        const rows = box.children;
        list.forEach((s, i) => {
          const row = rows[i];
          row.querySelector(".sp-meta").innerHTML =
            `<span class="sp-rev">实收 ${spNum(id, "amount", fmtW(s.actual))} / </span>目标 ${spNum(id, "target", fmtW(s.targetBase))}${spAvg(id, s)}`;
          row.querySelector(".sp-bar i").style.width = spBarW(id, s, list) + "%";
          const pctEl = row.querySelector(".sp-pct");
          if (animate)
            tweenNum(
              pctEl,
              parseFloat(pctEl.textContent) || 0,
              s.revPct,
              (v) => v.toFixed(2) + "%",
              1100,
            );
          else pctEl.textContent = s.revPct.toFixed(2) + "%";
        });
      }

      /* setW=true：心跳重建后直接落位（入场时交给 entrance 统一铺开）
         2026-10-16 需求：门店顺序不再按初诊完成率降序，改为与上方「业绩进度」
         面板完全一致的 MODEL.stores 原始顺序（神华/九星/青东/包百/校园/医院），
         两栏逐行一一对应，便于左右对照。
         2026-10-26 追加需求：打开页面就按完成率降序，两栏不再逐行对齐（对齐需求作废），
         排序口径见 storeOrder（点按钮可切到目标/初诊/完成率）。 */
      function renderRevisitRows(m, setW) {
        const id = "rowsRevisit";
        const list = storeOrder(id, m.stores);
        $("rowsRevisit").innerHTML = list
          .map((s) => {
            const done = fmtI(initActualOf(s)),
              goal = fmtI(s.initBase);
            return `<div class="sp-row" data-name="${s.name}">
              <div class="sp-l1">
                <span class="dot" style="background:${s.color}"></span>
                <span class="sp-name">${s.name}</span>
                <span class="sp-meta">初诊 ${spNum(id, "amount", done)} / 目标 ${spNum(id, "target", goal)}</span>
              </div>
              <div class="sp-bar-wrap">
                <span class="sp-bar"><i data-w="${spBarW(id, s, list)}"></i></span>
              </div>
              ${spPct(id, s.initPct)}
            </div>`;
          })
          .join("");
        storeTag(id); // 右上角单位跟随当前指标
        if (setW)
          $("rowsRevisit")
            .querySelectorAll("i[data-w]")
            .forEach((el) => (el.style.width = el.dataset.w + "%"));
      }
      renderRevisitRows(MODEL, false);
      /* 左栏两栏的排序按钮（2026-10-26 需求）：点哪个指标，就按它降序重排该面板，
         行内对应数字变金色加粗；两块面板各自独立，互不影响。 */
      document.querySelectorAll(".seg[data-sort]").forEach((seg) => {
        seg.addEventListener("click", (e) => {
          const btn = e.target.closest(".seg-btn");
          if (!btn) return;
          const id = seg.dataset.sort;
          const by = btn.dataset.by;
          if (STORE_SORT_ON[id] && STORE_SORT[id] === by) return; // 已是该模式
          STORE_SORT[id] = by;
          STORE_SORT_ON[id] = true;
          seg
            .querySelectorAll(".seg-btn")
            .forEach((b) => b.classList.toggle("on", b === btn));
          if (id === "rowsRev") renderRevRows(MODEL, true);
          else renderRevisitRows(MODEL, true);
          beatFade($(id));
        });
      });

      /* ══════════════════════════════════════════════════════════
       * ⑧ 右栏：顾问 / 医生排行（28~30px 行，首屏 7 行，可滚轮下翻看全部）
       * ══════════════════════════════════════════════════════════ */
      /* 排行面板的排序模式（2026-10-16 需求）：两块面板各自独立，初始「完成率」。
         pct = 业绩完成率（%）；amount = 业绩（万）；target = 业绩目标（万）；
         avg = 平均单体（元）。后两个 2026-10-26 新增。
         排序状态放在模块级：心跳重渲染（renderRank 被再次调用）时不会丢，
         用户切到「业绩」后一直保持。 */
      const RANK_MODE = { rowsConsult: "pct", rowsDoctor: "pct" };
      const RANK_ITEMS = {}; // containerId → 最近一次的数据，供按钮切换时原地重排
      /* 每行的「条形 + 行尾数字」（2026-10-26 需求）：
         数字一律贴到行最右，条形从姓名右侧一直铺到数字前 —— 即原来「业绩」那一列
         的位置也让给条形了。四种模式的条形与行尾数字永远是同一个指标，
         不会出现「条形看完成率、数字看业绩」的口径分裂：
           pct    绝对百分比，100% 封顶（完成率超过 100% 的条不再溢出）
           amount 占本列表最大业绩的比例（排序榜=相对长度，第一名必满格）
           target 占本列表最大业绩目标的比例（同上）
           avg    占本列表最大平均单体的比例（同上） */
      const RANK_METRIC = {
        pct: {
          val: (p) => clamp(p.pct, 0, 100),
          max: () => 100,
          text: (p) => `${p.pct.toFixed(2)}%`,
          unit: "完成率",
        },
        amount: {
          val: (p) => p.amount,
          max: (list) => Math.max(...list.map((p) => p.amount), 1e-6),
          text: (p) => fmtW(p.amount),
          unit: "单位：万元",
        },
        target: {
          val: (p) => p.target,
          max: (list) => Math.max(...list.map((p) => p.target), 1e-6),
          text: (p) => fmtW(p.target),
          unit: "单位：万元",
        },
        avg: {
          val: (p) => p.avgTicket,
          max: (list) => Math.max(...list.map((p) => p.avgTicket), 1e-6),
          text: (p) => fmtY(p.avgTicket),
          unit: "单位：元",
        },
      };

      function renderRank(containerId, items, setW) {
        const box = $(containerId);
        if (!box) return; // 判空：缺元素不拖垮整板
        const src = items || [];
        RANK_ITEMS[containerId] = src;
        const by = RANK_MODE[containerId] || "pct";
        /* 按当前模式降序；主指标并列时用另一个指标兜底，
           避免一堆 0.00% 的人每次心跳顺序乱跳（B 端看板最忌行号漂移）。
           「目标」并列很常见（同店同档目标），故兜底用业绩，其次完成率。 */
        const list = [...src].sort((a, b) =>
          by === "amount"
            ? b.amount - a.amount || b.pct - a.pct
            : by === "target"
              ? b.target - a.target || b.amount - a.amount || b.pct - a.pct
              : by === "avg"
                ? b.avgTicket - a.avgTicket || b.pct - a.pct
                : b.pct - a.pct || b.amount - a.amount,
        );
        const colorOf = (p) =>
          (STORES.find((s) => s.name === p.store) || {}).color || "#d4af37";
        /* 当前指标的刻度：pct 固定 0~100，amount/avg 取本列表最大值（至少给个极小值防除零） */
        const metric = RANK_METRIC[by] || RANK_METRIC.pct;
        const maxV = Math.max(metric.max(list), 1e-6);
        const wOf = (p) =>
          clamp((metric.val(p) / maxV) * 100, 0, 100).toFixed(1);
        /* 心跳（约每 8 分钟）会整块重写 innerHTML，必须先把 scrollTop 存下再还原，
           否则用户正往下翻时会被无声弹回顶部。 */
        const keepTop = box.scrollTop;
        box.innerHTML = list
          .map(
            (p, i) => `<div class="rk-row has-store">
              <span class="rk-badge ${i < 3 ? "r" + (i + 1) : ""}">${i + 1}</span>
              <span class="rk-name">${p.name}</span>
              <span class="rk-bar"><i data-w="${wOf(p)}" style="--c:${colorOf(p)}"></i></span>
              <span class="rk-pct">${metric.text(p)}</span>
            </div>`,
          )
          .join("");
        box.scrollTop = keepTop;
        if (setW)
          box.querySelectorAll("i[data-w]").forEach((el) => (el.style.width = el.dataset.w + "%"));
      }
      /* 面板右上角标签：2026-10-16 由「累计万元」改为「单位：万元」
         （行内的「万」字同时去掉，单位只在这里声明一次）。
         2026-10-26：单位跟着当前指标走 —— 完成率模式没有金额单位，
         平均单体是「元」而不是「万元」，标签不能一直写死「单位：万元」。 */
      const rankTag = (m) => {
        const unitOf = (id) => (RANK_METRIC[RANK_MODE[id]] || RANK_METRIC.pct).unit;
        setTxt("tagConsult", `全部 ${m.staff.consultants.length} 人 · ${unitOf("rowsConsult")}`);
        setTxt("tagDoctor", `全部 ${m.staff.doctors.length} 人 · ${unitOf("rowsDoctor")}`);
      };
      renderRank("rowsConsult", MODEL.staff.consultants, false);
      renderRank("rowsDoctor", MODEL.staff.doctors, false);
      rankTag(MODEL);
      /* 排序按钮：业绩 / 完成率 / 平均单体（后者只有咨询面板有）。点击后原地重排该面板
         （另一块不受影响），按钮高亮跟随，右上角标签的单位同步切换；
         setW=true 让条形宽度直接落位，不重播 1.4s 过渡。 */
      document.querySelectorAll(".seg[data-rank]").forEach((seg) => {
        seg.addEventListener("click", (e) => {
          const btn = e.target.closest(".seg-btn");
          if (!btn) return;
          const id = seg.dataset.rank;
          const by = btn.dataset.by;
          if (RANK_MODE[id] === by) return; // 已是该模式，不必重排
          RANK_MODE[id] = by;
          seg.querySelectorAll(".seg-btn").forEach((b) =>
            b.classList.toggle("on", b === btn),
          );
          renderRank(id, RANK_ITEMS[id], true);
          rankTag(MODEL); // 单位跟着指标走（完成率 / 万元 / 元）
          beatFade($(id));
        });
      });

      /* ══════════════════════════════════════════════════════════
       * ⑨ 底部折线：尺寸由容器反算，杜绝溢出
       * ══════════════════════════════════════════════════════════ */
      const bodyBox = document.querySelector(".trend-body");
      const TW = bodyBox.clientWidth,
        TH = bodyBox.clientHeight;
      /* 左侧留白（2026-10-19 需求）：删掉纵轴顶部的「万」字后，刻度数字整体左移到
         与面板头那条金色小竖条同一条竖线上（panel-hd 的 padding-left = 16px，
         换算成 svg 坐标约 15）。PAD_L 相应收窄，把省下的宽度还给绘图区。 */
      const AXIS_X = 15; // 刻度文字左边缘（svg 坐标）
      const PAD_L = 46,
        PAD_R = 18,
        PAD_T = 8,
        PAD_B = 24;
      const PLOT_W = TW - PAD_L - PAD_R,
        PLOT_H = TH - PAD_T - PAD_B; // 128
      const trendSvg = $("trendSvg");
      trendSvg.setAttribute("viewBox", `0 0 ${TW} ${TH}`);
      /* X 轴长度跟随 BI 实际数据（2026-10-18 需求）：原来横轴固定画满整月 31 天，
         BI 只到 18 号时，前 18 天被压在全宽 58% 里、右边一大截空白。
         现在取「最后一个有数据的日期」为终点 —— BI 多一天，轴就多一格。 */
      const lastDataIdx = (arr) => {
        for (let i = arr.length - 1; i >= 0; i--) if (arr[i] > 0) return i;
        return -1;
      };
      /* 以「所有系列里最后一个有数据的日期」为终点（SERIES 在下面才建，故延后赋值） */
      const dataDays = () => {
        let last = -1;
        Object.values(SERIES).forEach((se) => {
          last = Math.max(last, lastDataIdx(se.data));
        });
        return clamp(last + 1, 2, D); // 至少 2 个点才画得成线
      };
      let NDAY = 2; // 折线实际跨度（天数），SERIES 建好后按真实数据重算
      const xAt = (i) => PAD_L + (i * PLOT_W) / (NDAY - 1);
      /* 纵轴量程（2026-10-18 需求）：每个系列按自身数据自动定标 —— 选中某门店时
         纵轴跟着该店的业绩缩放，不再沿用「全部门店」的固定量程（那样单店曲线会贴底）。
         刻度固定 4 等分，步长取 1/1.5/2/2.5/3/4/5/6/8/10 ×10^k，保证标签是整数。
         daily 全 0（活动刚开月、还没抓到数据）时兜底 0~4，避免除以 0 变 NaN。 */
      const niceScale = (arr) => {
        const peak = Math.max(0, ...arr.filter((v) => Number.isFinite(v)));
        if (!(peak > 0)) return { max: 4, step: 1 };
        const target = peak * 1.15; // 顶部留 15% 余量
        const mag = Math.pow(10, Math.floor(Math.log10(target / 4)));
        for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
          const step = m * mag;
          if (step * 4 >= target - 1e-9) return { max: +(step * 4).toFixed(6), step };
        }
        return { max: 40 * mag, step: 10 * mag };
      };
      const fmtTick = (v) => {
        const r = Math.round(v * 100) / 100;
        return Number.isInteger(r) ? String(r) : String(+r.toFixed(1));
      };
      const yAt = (v, max) => PAD_T + (1 - v / max) * PLOT_H;

      function drawGrid(sc) {
        let html = "";
        for (let i = 1; i <= 4; i++) {
          const val = sc.step * i;
          const y = yAt(val, sc.max).toFixed(1);
          html += `<line class="grid-ln" x1="${PAD_L}" y1="${y}" x2="${TW - PAD_R}" y2="${y}" />`;
          html += `<text class="axis-txt" x="${AXIS_X}" y="${+y + 5}" text-anchor="start">${fmtTick(val)}</text>`;
        }
        /* X 刻度：每 5 天一格（第 1/5/10/15… 天），只画到数据末尾；
           末尾那天与上一格相距 ≥2 天时补一个标签，让「最后一天」始终能看到。
           2026-12-03 需求：数据天数 ≤10 时改成**逐日标注**。
           原因：活动刚开（第 3 天）时上面这套只落「第 1 天」和「最后一天」两个刻度，
           中间那天（12/2）既没有刻度文字、也没有圆点，看起来像当天数据丢了；
           实际 12/2 是有数据的（45.26 万），曲线也过这个点。
           天数多了（>10）仍回到 5 天一格，避免 41 天全标满把轴挤花。 */
        let xt;
        if (NDAY <= 10) {
          xt = Array.from({ length: NDAY }, (_, i) => i);
        } else {
          xt = [0, 4, 9, 14, 19, 24, 29].filter((i) => i < NDAY);
          if (NDAY - 1 - xt[xt.length - 1] >= 2) xt.push(NDAY - 1);
        }
        xt.forEach((i) => {
          html += `<text class="axis-txt" x="${xAt(i).toFixed(1)}" y="${TH - 6}" text-anchor="middle">${dayLabel(i)}</text>`;
        });
        /* 单位「万」已按 2026-10-19 需求删除（面板上方不再有单位标，
           靠 tooltip 里的「万」字说明口径） */
        $("tGrid").innerHTML = html;
      }

      /* 缺失日标记（2026-10-20）：某天 daily.json 里没有行时，在零线上画一个空心点。
         这样「没抓到数据」和「当天业绩真的为 0」在图上能分辨开，
         不至于像之前那样只看到一条贴着底边的平线、以为业绩掉没了。 */
      function drawGapMarks() {
        const g = $("tGap");
        if (!g) return;
        const y0 = (PAD_T + PLOT_H).toFixed(1);
        let html = "";
        for (let i = 0; i < NDAY; i++) {
          if (HAS[i]) continue;
          html += `<circle class="gap-dot" cx="${xAt(i).toFixed(1)}" cy="${y0}" r="2.6" />`;
        }
        g.innerHTML = html;
      }

      const SERIES = {
        all: { name: "全部门店", color: "#f0cf7a", data: dailyAll },
      };
      STORES.forEach(
        (s) =>
          (SERIES[s.id] = {
            name: s.name,
            color: s.color,
            data: dailyByStore[s.id],
          }),
      );
      const rescaleSeries = (se) => {
        se.sc = niceScale(se.data);
        se.y = se.data.map((v) => yAt(v, se.sc.max));
        se.cum = se.data.reduce(
          (acc, v) => (acc.push((acc[acc.length - 1] || 0) + v), acc),
          [],
        );
      };
      Object.values(SERIES).forEach(rescaleSeries);
      NDAY = dataDays(); // BI 数据到第几天，横轴就画几天
      drawGrid(SERIES.all.sc);
      drawGapMarks();

      const lineEl = $("lgLine"),
        areaEl = $("lgArea"),
        pulseEl = $("lgPulse"),
        endDotEl = $("lgEndDot");
      let curKey = "all";
      let dispY = SERIES[curKey].y.slice(); // 折线当前显示的 y（用于插值起点）
      /* 平滑曲线（2026-10-19 需求：折线改曲线图）。
         用单调三次 Hermite（等价 d3.curveMonotoneX）：曲线严格经过每个数据点，
         且两个点之间不会冲出数据范围 —— 普通 Catmull-Rom 在 0 值附近会鼓出负值弧线。 */
      function smoothD(pts) {
        const n = pts.length;
        if (n < 2) return "";
        const f = (v) => v.toFixed(1);
        if (n === 2) return `M ${f(pts[0][0])},${f(pts[0][1])} L ${f(pts[1][0])},${f(pts[1][1])}`;
        const dx = [],
          slope = [];
        for (let i = 0; i < n - 1; i++) {
          dx[i] = pts[i + 1][0] - pts[i][0];
          slope[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1);
        }
        const m = new Array(n);
        m[0] = slope[0];
        m[n - 1] = slope[n - 2];
        for (let i = 1; i < n - 1; i++) {
          if (slope[i - 1] * slope[i] <= 0) {
            m[i] = 0; // 拐点（峰/谷）：切线取水平，避免过冲
          } else {
            const w1 = 2 * dx[i] + dx[i - 1];
            const w2 = dx[i] + 2 * dx[i - 1];
            m[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
          }
        }
        let d = `M ${f(pts[0][0])},${f(pts[0][1])}`;
        for (let i = 0; i < n - 1; i++) {
          const h = dx[i] / 3;
          d +=
            ` C ${f(pts[i][0] + h)},${f(pts[i][1] + m[i] * h)}` +
            ` ${f(pts[i + 1][0] - h)},${f(pts[i + 1][1] - m[i + 1] * h)}` +
            ` ${f(pts[i + 1][0])},${f(pts[i + 1][1])}`;
        }
        return d;
      }
      function pathsOf(y) {
        /* 只画到 NDAY（有数据的最后一天），避免末尾的补 0 点越出绘图区右边界 */
        const pts = y.slice(0, NDAY).map((yy, i) => [xAt(i), yy]);
        const dLine = smoothD(pts);
        const base = (PAD_T + PLOT_H).toFixed(1);
        const x0 = pts[0][0].toFixed(1),
          x1 = pts[pts.length - 1][0].toFixed(1);
        return {
          dLine,
          dArea: dLine + ` L ${x1},${base} L ${x0},${base} Z`,
        };
      }
      function paint(key, yOverride, colorOverride) {
        const se = SERIES[key],
          y = yOverride || se.y,
          color = colorOverride || se.color;
        const { dLine, dArea } = pathsOf(y);
        lineEl.setAttribute("d", dLine);
        areaEl.setAttribute("d", dArea);
        lineEl.setAttribute("stroke", color);
        $("tAreaA").setAttribute("stop-color", color);
        pulseEl.setAttribute("cx", xAt(NDAY - 1));
        pulseEl.setAttribute("cy", y[NDAY - 1]);
        pulseEl.setAttribute("stroke", color);
        endDotEl.setAttribute("cx", xAt(NDAY - 1));
        endDotEl.setAttribute("cy", y[NDAY - 1]);
      }
      function mixColor(h0, h1, t) {
        const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
        const a = p(h0),
          b = p(h1);
        return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(",")})`;
      }
      paint(curKey);

      /* 折线过渡：从 fromY（旧像素位置）动到 key 系列的目标位置。
         用「归一化高度」插值 —— 这样即便换系列时纵轴量程变了，
         起点仍精确落在旧曲线上，终点落在新量程上，不会跳。 */
      function tweenPaint(key, fromY, fromC, dur) {
        const to = SERIES[key];
        const ratio = (y) => 1 - (y - PAD_T) / PLOT_H;
        const fromR = fromY.map(ratio);
        const yOf = (r) => PAD_T + (1 - r) * PLOT_H;
        const t0 = performance.now();
        (function frame(now) {
          const k = clamp((now - t0) / dur, 0, 1),
            e = easeOut(k);
          paint(
            key,
            to.y.map((ty, i) => yOf(lerp(fromR[i], ratio(ty), e))),
            fromC === to.color ? fromC : mixColor(fromC, to.color, e),
          );
          if (k < 1) requestAnimationFrame(frame);
          else paint(key);
        })(t0);
      }

      function switchSeries(key) {
        if (key === curKey || !SERIES[key]) return;
        const fromY = SERIES[curKey].y.slice(),
          fromC = SERIES[curKey].color;
        curKey = key;
        $("selLabel").textContent = SERIES[key].name;
        document
          .querySelectorAll("#selMenu li")
          .forEach((li) => li.classList.toggle("cur", li.dataset.key === key));
        /* 纵轴随所选系列重定标（关卡需求：选门店后按该店业绩缩放） */
        drawGrid(SERIES[key].sc);
        tweenPaint(key, fromY, fromC, 300);
        dispY = SERIES[key].y.slice();
      }

      (function initSelect() {
        const sel = $("sel"),
          menu = $("selMenu");
        /* 菜单顺序（2026-11-25 需求）：「三级医院」提到「神华店」上面（紧跟「全部门店」），
           其余门店保持 CONFIG.order 原序。
           ⚠ 只重排这个筛选菜单，不动 STORES 本身 —— 左栏「业绩进度」两栏列表、
           水球弧段、各排名表都依赖 STORES 的原序，改数据源会连带它们一起错位。 */
        const SEL_TOPN = ["三级医院"];
        const selStores = [
          ...STORES.filter((s) => SEL_TOPN.includes(s.name)),
          ...STORES.filter((s) => !SEL_TOPN.includes(s.name)),
        ];
        menu.innerHTML =
          `<li class="all cur" data-key="all"><span class="dot"></span>全部门店</li>` +
          selStores
            .map(
              (s) =>
                `<li data-key="${s.id}"><span class="dot" style="background:${s.color}"></span>${s.name}</li>`,
            )
            .join("");
        $("selBtn").addEventListener("click", (e) => {
          e.stopPropagation();
          sel.classList.toggle("open");
        });
        menu.addEventListener("click", (e) => {
          const li = e.target.closest("li");
          if (!li) return;
          switchSeries(li.dataset.key);
          sel.classList.remove("open");
        });
        document.addEventListener("click", () => sel.classList.remove("open"));
        document.addEventListener(
          "keydown",
          (e) => e.key === "Escape" && sel.classList.remove("open"),
        );
      })();

      (function initHover() {
        const pad = $("hoverPad"),
          tip = $("tip"),
          hLn = $("hoverLn"),
          hDot = $("hoverDot");
        pad.setAttribute("x", PAD_L);
        pad.setAttribute("y", PAD_T);
        pad.setAttribute("width", PLOT_W);
        pad.setAttribute("height", PLOT_H);
        trendSvg.addEventListener("mousemove", (e) => {
          const r = trendSvg.getBoundingClientRect();
          const mx = (e.clientX - r.left) / SCALE;
          const i = clamp(
            Math.round((mx - PAD_L) / (PLOT_W / (NDAY - 1))),
            0,
            NDAY - 1,
          );
          const se = SERIES[curKey],
            x = xAt(i),
            y = se.y[i];
          hLn.style.display = hDot.style.display = "";
          hLn.setAttribute("x1", x);
          hLn.setAttribute("x2", x);
          hLn.setAttribute("y1", PAD_T);
          hLn.setAttribute("y2", PAD_T + PLOT_H);
          hDot.setAttribute("cx", x);
          hDot.setAttribute("cy", y);
          hDot.setAttribute("stroke", se.color);
          tip.style.display = "block";
          tip.innerHTML = HAS[i]
            ? `${dayFull(i)} · <b>${se.data[i].toFixed(2)}</b> 万<br>累计 <b>${se.cum[i].toFixed(2)}</b> 万 · ${se.name}`
            : `${dayFull(i)} · <b class="na">暂无数据</b><br>累计 <b>${se.cum[i].toFixed(2)}</b> 万 · ${se.name}`;
          /* 2026-12-02：翻不翻到左边，改看「右边缘会不会出界」，不再只看天数比例 ——
             活动刚开始只有 1~2 天数据时 NDAY 很小（今天 NDAY=2），最后一天 i=1
             不满足 2/3 条件，tip 从点的右侧展开被面板裁掉，12 月 2 日那条看不全。 */
          const tw = tip.offsetWidth / SCALE;
          let tipLeft = i > (NDAY * 2) / 3 ? x - tw - 16 : x + 16;
          if (tipLeft + tw > TW - 4) tipLeft = x - tw - 16; // 右侧放不下 → 翻到点的左边
          if (tipLeft < 4) tipLeft = 4; // 左边也放不下 → 贴住面板左沿
          tip.style.left = tipLeft + "px";
          /* 高度按 tip 实际高度收底，原来写死 60 时两行文案会有一条边被面板切掉 */
          const th = tip.offsetHeight / SCALE;
          tip.style.top = clamp(y - 30, 4, Math.max(4, TH - th - 4)) + "px";
        });
        trendSvg.addEventListener("mouseleave", () => {
          tip.style.display = "none";
          hLn.style.display = hDot.style.display = "none";
        });
      })();

      /* ══════════════════════════════════════════════════════════
       * ⑩ 入场编排 + KPI 数字滚动
       * ══════════════════════════════════════════════════════════ */
      (function entrance() {
        const setNumbers = (k) => {
          setHTML("vDays", daysHTML(T * k));
          setTxt("vInit", fmtI(totalInit * k));
          setTxt("vTodayInit", fmtI(DATA.kpi.todayInit * k));
          setTxt("vTodayRev", fmt2(DATA.kpi.todayRev * k));
          drawRT(KPI.timePct * k);
          drawRI(KPI.initPct * k);
        };
        document
          .querySelectorAll(".rv")
          .forEach((el) => el.classList.add("in"));
        if (!ANIM) {
          document
            .querySelectorAll("i[data-w]")
            .forEach((el) => (el.style.width = el.dataset.w + "%"));
          setNumbers(1);
          return;
        }
        const rvs = document.querySelectorAll(".rv");
        document
          .querySelectorAll(".rv")
          .forEach((el) => el.classList.remove("in"));
        rvs.forEach((el, i) =>
          setTimeout(() => el.classList.add("in"), 120 + i * 80),
        );
        setTimeout(
          () =>
            document
              .querySelectorAll("i[data-w]")
              .forEach((el) => (el.style.width = el.dataset.w + "%")),
          650,
        );
        const t0 = performance.now(),
          DUR = 1800;
        (function frame(now) {
          const k = easeOut(clamp((now - t0) / DUR, 0, 1));
          setNumbers(k);
          if (k < 1) requestAnimationFrame(frame);
        })(t0);
      })();

      /* ══════════════════════════════════════════════════════════
       * ⑪ 时钟
       * ══════════════════════════════════════════════════════════ */
      (function clock() {
        const WD = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
        const p = (n) => String(n).padStart(2, "0");
        (function tick() {
          const d = new Date();
          $("clkTime").textContent =
            `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
          $("clkDate").textContent =
            `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${WD[d.getDay()]}`;
          setTimeout(tick, 1000);
        })();
      })();

      /* ══════════════════════════════════════════════════════════
       * ⑫ 数据心跳：每 5 分钟重新抓取 BI 数据并全量刷新（页面不重载）
       * ══════════════════════════════════════════════════════════ */
      const ENTRANCE_END = performance.now() + (ANIM ? 2600 : 0);
      let curArc = heroEntries(MODEL).map((s) => s.revPct); // 5 段弧当前完成率（按站位顺序）
      let heroCur = KPI.revPct; // 水球当前水位
      let ringCur = { time: KPI.timePct, init: KPI.initPct };
      const beatFade = (el) => {
        el.classList.remove("bfade");
        void el.offsetWidth;
        el.classList.add("bfade");
      };

      /* KPI 卡：天数/初诊数字 + 两只环同步补间（第 1 卡显示天数，无数字滚动） */
      function updateKPI(m, animate) {
        const setN = (id, to, fmt) => {
          const el = $(id);
          if (!el) return; // 页面里没这个元素就跳过，不拖垮整页
          if (!animate) {
            el.textContent = fmt(to);
            return;
          }
          const from =
            parseFloat((el.textContent + "").replace(/[^\d.-]/g, "")) || 0;
          tweenNum(el, from, to, fmt);
        };
        setHTML("vDays", daysHTML(T));
        setN("vInit", m.totalInit, fmtI);
        setN("vTodayInit", m.kpi.todayInit, fmtI);
        setN("vTodayRev", m.kpi.todayRev, fmt2);
        setN("vAvgTicket", m.kpi.avgTicket, fmtY); // 平均单体（2026-10-16 新增卡）
        setTxt("subAvgTicket", todayTicketHTML(m.kpi)); // 今日单体（2026-10-19）
        $("subInit").textContent = `初诊目标：${fmtI(m.totalInitBase)} 人`;
        const to = {
          time: m.kpi.timePct,
          init: m.kpi.initPct,
        };
        if (!animate) {
          drawRT(to.time);
          drawRI(to.init);
        } else {
          const from = ringCur,
            t0 = performance.now(),
            DUR = 900;
          (function f(now) {
            const k = easeOut(clamp((now - t0) / DUR, 0, 1));
            drawRT(lerp(from.time, to.time, k));
            drawRI(lerp(from.init, to.init, k));
            if (k < 1) requestAnimationFrame(f);
          })(t0);
        }
        ringCur = to;
      }

      /* 中央 Hero：弧段生长 / 水位升降 / 主数字滚动 / 左右标签同步 */
      function updateHero(m, animate) {
        const target = m.kpi.revPct;
        fitHeroNumber(target.toFixed(2) + "%"); // 字号按终态适配，滚动中宽度稳定
        const fromArc = curArc.slice(),
          fromHero = heroCur,
          toRev = m.totalRev,
          toBase = m.totalBase,
          fromRev = heroRev,
          fromBase = heroBase;
        const apply = (k) => {
          heroEntries(m).forEach((s, i) => {
            const p = lerp(fromArc[i], s.revPct, k);
            drawProgress(i, p);
            labels[i].querySelector(".pct").textContent = p.toFixed(2) + "%";
            labels[i].querySelector(".bar i").style.width =
              clamp(p, 0, 100) + "%";
            const tEl = labels[i].querySelector(".today");
            /* 心跳同步今日初诊/今日业绩；文本没变就不重写 innerHTML，
               否则每帧重建节点会丢掉 fitTodayVal 设的字号自适应 */
            if (tEl) {
              const html = todayHTML(s);
              if (tEl.dataset.html !== html) {
                tEl.innerHTML = html;
                tEl.dataset.html = html;
                fitTodayVal(labels[i]);
              }
            }
          });
          const hp = lerp(fromHero, target, k);
          drawWaves(hp);
          hPct.textContent = hp.toFixed(2) + "%";
          hSubVal.textContent = heroSubText(
            lerp(fromRev, toRev, k),
            lerp(fromBase, toBase, k),
          );
        };
        if (!animate) apply(1);
        else tween(950, apply);
        curArc = heroEntries(m).map((s) => s.revPct);
        heroCur = target;
        heroRev = toRev;
        heroBase = toBase;
      }

      /* 底部折线：序列整体替换 + 300~700ms 插值；当前系列量程变档时重建网格 */
      function updateTrend(m, animate) {
        SERIES.all.data = m.daily.all;
        m.stores.forEach((s) => (SERIES[s.id].data = m.daily.byId[s.id]));
        HAS = (m.daily.has || HAS).slice(); // 缺失日标记跟着心跳一起更新
        /* 横轴跨度跟着 BI 的数据走：BI 多了新的一天，轴自动延长一格 */
        NDAY = dataDays();
        /* 每个系列按自己新的数据重新定标（选门店时纵轴同样跟着走） */
        Object.values(SERIES).forEach(rescaleSeries);
        drawGrid(SERIES[curKey].sc);
        drawGapMarks();
        const fromY = dispY;
        dispY = SERIES[curKey].y.slice();
        if (!animate) {
          paint(curKey);
          return;
        }
        tweenPaint(curKey, fromY, SERIES[curKey].color, 700);
      }

      /* 一次心跳 = 全板原地刷新 */
      function applyModel(m, animate) {
        /* 2026-12-03 需求：心跳刷新后自动回到完整显示（隐藏金额只是一次性查看态，
           与用户确认的「不切换 + 心跳恢复」一致）。必须在 updateHero 之前摘掉，
           否则这一拍还会按隐藏态写「目标」文案。 */
        if (revHidden) setRevHidden(false);
        updateKPI(m, animate);
        updateChips(m);
        updateHero(m, animate);
        updateRevRows(m, animate);
        renderRevisitRows(m, true);
        beatFade($("rowsRevisit"));
        rankTag(m);
        renderRank("rowsConsult", m.staff.consultants, true);
        beatFade($("rowsConsult"));
        renderRank("rowsDoctor", m.staff.doctors, true);
        beatFade($("rowsDoctor"));
        updateTrend(m, animate);
      }


      /* 节拍器：每 HB_MS 拍一次，入场动画结束后才开拍 */
      const hbBox = $("hbBox"),
        hbText = $("hbText");
      let nextAt = Date.now() + HB_MS,
        flashUntil = 0,
        lastSync = "",
        hbT = 0;
      setInterval(() => {
        if (performance.now() < ENTRANCE_END) return;
        loadDashboardData() // 心跳：走 cache:"no-cache" 条件重验证，保证拿到 CI 刚更新的数据
          .then((fresh) => {
            if (fresh.campaign.today !== T) {
              location.reload(); // 跨天：整页重载，时间轴按新天数重排
              return;
            }
            MODEL = fresh.model;
            applyModel(MODEL, true);
            setFoot(fresh.updatedAt);
          })
          .catch((e) => console.warn("数据心跳取数失败,保留当前数据", e));
        nextAt = Date.now() + HB_MS;
        lastSync = new Date().toTimeString().slice(0, 8);
        flashUntil = Date.now() + 3200;
        hbBox.classList.remove("flash");
        void hbBox.offsetWidth;
        hbBox.classList.add("flash");
        clearTimeout(hbT);
        hbT = setTimeout(() => hbBox.classList.remove("flash"), 1200);
      }, HB_MS);

      /* 指示器文案：刷新后 3.2s 显示「已同步」，平时显示倒计时 */
      setInterval(() => {
        if (Date.now() < flashUntil) {
          hbText.textContent = `已同步数据 · ${lastSync}`;
          return;
        }
        const left = Math.max(0, nextAt - Date.now());
        hbText.textContent = ` 下次自动刷新时间 ${p2(Math.floor(left / 60000))}:${p2(Math.floor((left % 60000) / 1000))}`;
      }, 500);
