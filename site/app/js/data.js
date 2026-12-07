/* ═══════════════════════════════════════════════════════════════
 * 13周年庆数据看板 · 数据层（js/data.js）
 * 职责：拉取 BI 爬虫生成的 JSON（GitHub Pages /data/*.json，每 10 分钟更新），
 *       装配成渲染层（main.js）需要的模型。业务数字不再写死在页面里。
 *
 * BI 里没有、页面又需要的字段，全部集中在下方 CONFIG，改这里即可：
 *   - storeExtras：各店弧段颜色 + 复诊到店率%（BI 无此指标，手填）
 *   - extraStores：BI 里没有的弧段（如"三级医院"），不用可整段删空
 *   - channels：   渠道 chip 与 BI 表的对应关系（自动取"合计"行）
 * ═══════════════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  const CONFIG = {
    /* 冲刺目标 = 基础目标 × SPRINT_K */
    sprintK: 1.18,
    /* 门店展示顺序（决定弧段从右上开始、左右镜像的排布；不存在的名字会被忽略）
       「三级医院」是周年庆页面上的叫法，BI 门店表里这家店叫「医院」（见 aliases）。 */
    order: ["神华店", "九星店", "青东店", "包百店", "校园店", "三级医院"],
    /* 页面叫法 → BI 门店表里的实际名字。找不到再按原名找，两边任一侧改名都不会断：
       - BI 里叫「医院」、页面叫「三级医院」 → 走别名
       - 哪天 BI 直接改名成「三级医院」     → 原名命中，别名自动失效，无需再改代码 */
    aliases: { 三级医院: "医院" },
    /* 各店颜色（决定弧段与列表圆点）。
       revisit（复诊到店率，BI 无此指标、手填）：2026-09-29 起「初诊进度」区块已改用
       BI 原生的初诊到诊/初诊目标/初诊完成率，此字段目前没有页面在用，先留着备用。 */
    storeExtras: {
      神华店: { color: "#d9b876", revisit: 74 },
      九星店: { color: "#c99572", revisit: 62 },
      青东店: { color: "#8fb5a4", revisit: 81 },
      包百店: { color: "#86a0b4", revisit: 66 },
      /* 2026-11-13 需求：校园店改用原来「九星店」的色值 #c99572（原 #cfc9ba 偏灰，
         九星下线后这个暖铜色正好空出来）。弧段、列表圆点、框里的条形都用这一处。 */
      校园店: { color: "#c99572", revisit: 59 },
      三级医院: { color: "#b98da0", revisit: 78 },
    },
    /* 尚未进 BI 的门店：用配置值先占位（实收=目标×完成率），保住版式。
       ★ 自动接管：一旦 BI 的门店表里出现同名（或别名）门店，占位会让位给真实数据，
         不会出现"同名算两遍"或"两版数字打架"。
       2026-09-29：「三级医院」在 BI 门店表里已上线（BI 里叫「医院」），
       占位置空，全部改用真实数据。留空即可 —— 一旦往里加，弧段就会多出一段。
       要临时恢复占位展示：把 { id:"sy", name:"三级医院", color:"#b98da0",
       targetBase:270, revPct:68.1, initBase:740, initPct:64.3, revisit:78 } 填回来。 */
    extraStores: [],
    /* 圆环版式最多几段（2026-11-13：九星店下线后圆环重排成 5 段，渲染层的
       SEGMENTS 也只剩 5 个槽位，这里必须同步 —— 否则第 6 家店会取到不存在的
       弧段/门店框，heroEnter 遍历到 undefined 会抛错）。
       BI 门店数超过它时，多出来的店会被丢掉并打印警告，汇总指标按剩下的算，
       保证大屏数字与弧段对得上账。真要多加一家店，得同步改 main.js 的 SEGMENTS。 */
    maxSegments: 5,
    /* 渠道 chip ↔ BI 表：cum=累计到诊 target=总目标 today=今日到诊（取"合计"行） */
    channels: [
      { name: "网电", file: "web", color: "#d9b876" },
      { name: "市场", file: "market", color: "#c99572" },
      { name: "老带新", file: "referral", color: "#8fb5a4" },
    ],
    /* 顶部两枚 chip 卡的排布（2026-10-13 起）：
       第 3 张卡 = 网电 + 老带新；第 4 张卡 = 市场 + 市场一组 + 市场二组。
       group 项来自 market_groups.json（BI「市场各小组数据」表，业绩口径）：
         到诊人数 → 人数，总业绩 → 总业绩(万)，今日到诊 → 今日，今日业绩 → 今日业绩 */
    channelCards: [
      {
        target: "chChipsA",
        items: [{ channel: "网电" }, { channel: "老带新" }],
      },
      {
        target: "chChipsB",
        items: [
          { channel: "市场" },
          { group: "市场一组" },
          { group: "市场二组" },
        ],
      },
    ],
    /* 市场各小组的展示顺序与颜色（名字要和 BI「所属部门」列完全一致）。
       「市场一组」颜色 2026-10-16 由蓝色 #86a0b4 改成 #b98da0 ——
       与「三级医院」门店圆点同色（用户指定：一组用这个粉色）。 */
    groups: [
      { name: "市场一组", color: "#b98da0" },
      { name: "市场二组", color: "#cfc9ba" },
    ],
  };

  /* 数据地址（按顺序尝试，命中即用）：
     看板现在位于站点根目录（https://beiteruier.github.io/solid-tribble/），
     所以首选 "data/"；本地双击打开 / 任意静态服务器时用绝对地址兜底。 */
  const BASES = ["data/", "https://beiteruier.github.io/solid-tribble/data/"];
  const RETRY_MAX = 3; // 429 / 网络抖动时的重试次数
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* 取一个 JSON。
     ⚠ 关于缓存（2026-10-15 实测纠正）：GitHub Pages 的 CDN **不把查询串当缓存键**。
       实测 7 分钟内 `bundle.json` 与 `bundle.json?t=随机数` 返回的数据完全一致，
       Age 一路递增（0→45→90→…）说明两者命中同一个缓存对象 ——
       所以老写法 `?t=Date.now()` 对 Pages 是**无效的**，绕过不了缓存，
       页脚「更新于」因此会比 CI 落后 0~5 分钟（Pages 固定发 Cache-Control: max-age=600）。
     现在改用 `cache: 'no-cache'`：浏览器/CDN 会带 If-None-Match 做条件重验证，
       内容没变回 304（几乎不耗流量），变了就拿最新的 —— 这才是真正有效的绕过方式。
       代价是每次取数会回源一次，但合并成 bundle 后每次加载只有 1 个数据请求
       （合并前是 8 个），完全在可承受范围内。
     429 是 Pages 的限流响应，这里做指数退避（0.8s → 1.6s → 3.2s + 抖动）重试，
     避免偶发限流直接让整页空白。
     注意 4xx（除 429 外）不做重试 —— 尤其是 404：文件确实不存在，重试只是白等，
     会拖慢 bundle 缺失时的回退路径。只重试 429、5xx 和网络错误。 */
  async function fetchJSON(file) {
    let lastErr;
    for (const base of BASES) {
      for (let attempt = 0; attempt <= RETRY_MAX; attempt++) {
        const url = base + file + ".json";
        try {
          const res = await fetch(url, { cache: "no-cache" });
          if (res.status === 429) throw new Error("HTTP 429 限流"); // 可重试
          if (!res.ok) {
            // 4xx 是确定性失败，重试没有意义；标记 fatal 让下面的 catch 直接跳出
            const e = new Error("HTTP " + res.status);
            e.fatal = res.status >= 400 && res.status < 500;
            throw e;
          }
          return await res.json();
        } catch (e) {
          lastErr = e;
          if (e.fatal || attempt === RETRY_MAX) break; // fatal 直接换下一个 base
          await wait(800 * Math.pow(2, attempt) + Math.random() * 400);
        }
      }
    }
    throw new Error("取数失败: " + file + " (" + lastErr + ")");
  }

  const num = (v) => (v === "" || v == null || isNaN(+v) ? 0 : +v);

  /* 激励榜单的三类奖项：key = ranks 里的表键；label = 弹窗里显示的项目名；
     kind 决定值的格式化（pct 百分比 / money 元）。
     顺序即弹窗里的行序（用户给的原型就是这个顺序）。 */
  /* 周排名表各自的「项目名」（顺序即弹窗里的分块顺序）。
     2026-10-27 用户要求：表里不再带「第一名」后缀（项目名本身已经能区分），
     所以 label 直接就是项目名，去掉尾缀。
     2026-12-07：BI 把「咨询数据-完成率排名(周)」改成按周返回全部咨询、并把
     「平均单体」并进同一张表（原来单开「咨询数据-平均单体排名(周)」），
     因此加 src 指定原始表 —— consult / ticket 都读同一张咨询表；
     rankRe 指名次列（BI 直接给「业绩完成率_排名」「平均单体_排名」），
     取不到才退回按值排序编号。 */
  const INCENTIVE_ITEMS = [
    { key: "consult", label: "健康顾问完成率", src: "consult", nameRe: /咨询人员|咨询|姓名/, valRe: /完成率/, rankRe: /完成率.*(排名|名次)/, kind: "pct" },
    { key: "ticket", label: "健康顾问单体", src: "consult", fallback: "ticket", nameRe: /咨询人员|咨询|姓名/, valRe: /平均单体/, rankRe: /平均单体.*(排名|名次)/, kind: "money" },
    { key: "store", label: "机构周业绩", src: "store", nameRe: /门店/, valRe: /完成率/, rankRe: /(排名|名次)/, kind: "pct" },
  ];

  /* 周排名表 → { weeks:[{week,date,blocks:[{key,label,kind,rows:[{rank,who,value}]}]}], empty }
     按周合并；周的排序优先用「年周_时间」，没有日期就按周序号。
     2026-12-07 起 blocks 里铺开当周全部人员/门店（原来每周只留第 1 名）。
     opts.today（UTC 毫秒）：今天；opts.maxWeek：当前活动第几周。
     两个都用于裁掉「还没开始的周」，见下方 shownWeeks。 */
  function buildIncentive(ranks, opts) {
    /* 周序号解析（2026-12-07 第二次需求）：BI「行号」列给的是中文数字（第一周/第二周/
       第三周），只按 /\d+/ 抓数字会全部解析成 0，周次排序就退化。中英文数字都认：
         「第3周」「第 3 周」→ 3；「第三周」→ 3；「第十二周」→ 12；解析不出返回 0。 */
    const CN_DIGIT = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const weekNo = (w) => {
      const t = String((w && w.week) || w || "");
      const d = /(\d+)/.exec(t);
      if (d) return +d[1];
      const c = /第\s*([一二三四五六七八九十]+)\s*周/.exec(t);
      if (!c) return 0;
      const s = c[1];
      if (s === "十") return 10;
      const m = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
      if (m) return (m[1] ? CN_DIGIT[m[1]] : 1) * 10 + (m[2] ? CN_DIGIT[m[2]] : 0);
      return CN_DIGIT[s] || 0;
    };
    const colOf = (raw, res, exclude) => {
      const cols = (raw && raw.columns) || [];
      for (const re of res) {
        const c = cols.find(
          (x) => re.test(String(x)) && !(exclude && exclude.test(String(x))),
        );
        if (c) return c;
      }
      return null;
    };
    const byWeek = new Map();
    INCENTIVE_ITEMS.forEach((item) => {
      /* 2026-12-07 过渡兜底：BI 已把「平均单体」并进咨询完成率表，但抓数还没跟上时
         （旧 JSON 里没有这一列）先退回旧的「咨询数据-平均单体排名(周)」，
         下一次抓取带回新列后自动不再读它，前端不用再改。 */
      const hasVal = (x) =>
        !!x && !!(x.rows || []).length && !!colOf(x, [item.valRe], /排名|名次/);
      const raw = hasVal(ranks[item.src])
        ? ranks[item.src]
        : ranks[item.fallback] || ranks[item.src];
      if (!raw || !(raw.rows || []).length) return;
      /* ⚠ 周列不能简单用 /周/ 找：门店表的列是 [行号, 年周_时间, 门店, 业绩完成率]，
         /周/ 会先命中「年周_时间」，把日期当成周次，结果每周都被拆成单独一"周"。
         所以先排除日期列，再找 周数/行号。 */
      const weekCol =
        colOf(raw, [/^(?!.*(年周|时间|日期)).*周/]) || colOf(raw, [/行号/]);
      const dateCol = colOf(raw, [/年周/, /时间/, /日期/]);
      const nameCol = colOf(raw, [item.nameRe]);
      /* ⚠ 排除「业绩完成率_排名」「平均单体_排名」这类名次列（实测 BI 会多给一列排名，
         值恒为 1.0）—— 不排除的话 /完成率/ 会先命中排名列，整榜数字全变 100%。 */
      const valCol = colOf(raw, [item.valRe], /排名|名次/);
      /* 名次列（2026-12-07）：BI 现在每张周排名表都直接给「…_排名」，
         用它比前端按值重排更贴合报表（并列名次也一致）；取不到才按值排序编号。 */
      const rankCol = colOf(raw, [item.rankRe]);
      if (!nameCol || !valCol) return;
      /* 完成率口径：这几张周排名表 BI 给的都是 0~1 的小数（1.663 = 166.3%）。
         按整列最大值判断 —— 全列都 ≤10 一定是小数口径（百分数口径会出现 100+ 的值），
         比逐值判断安全：1.663 这种"看着像百分数"的小数不会再被当成 1.66%。 */
      const nums = (raw.rows || []).map((r) => num(r[valCol]));
      const pctK = item.kind === "pct" && Math.max(...nums, 0) <= 10 ? 100 : 1;
      (raw.rows || []).forEach((r, i) => {
        const who = r[nameCol] == null ? "" : String(r[nameCol]).trim();
        if (!who) return; // 空行跳过（BI 末尾常有合计/空白行）
        const wRaw = weekCol ? String(r[weekCol] == null ? "" : r[weekCol]).trim() : "";
        /* 周键：优先取「第N周」里的数字，两张表写法略有差异（第1周 / 第 1 周）也能并到同一周 */
        const digits = /(\d+)/.exec(wRaw);
        const wKey = digits ? "w" + digits[1] : wRaw || "w" + (i + 1);
        const dateStr = dateCol ? String(r[dateCol] == null ? "" : r[dateCol]).trim() : "";
        const d = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(dateStr);
        const order = d ? Date.UTC(+d[1], +d[2] - 1, +d[3]) : 0;
        if (!byWeek.has(wKey))
          byWeek.set(wKey, {
            week: wRaw || `第${i + 1}周`,
            date: dateStr,
            order,
            blocks: new Map(), // item.key → { key, label, kind, byWho }
          });
        const wb = byWeek.get(wKey);
        let blk = wb.blocks.get(item.key);
        if (!blk)
          wb.blocks.set(
            item.key,
            (blk = { key: item.key, label: item.label, kind: item.kind, byWho: new Map() }),
          );
        const value = num(r[valCol]) * pctK;
        const prev = blk.byWho.get(who);
        /* 同一周同一个人出现两行（BI 偶发重复）时只留成绩好的那行 */
        if (!prev || value > prev.value)
          blk.byWho.set(who, { who, value, rank: rankCol ? num(r[rankCol]) : 0 });
      });
    });
    /* 每周 → 按 INCENTIVE_ITEMS 的固定顺序排好的指标块；块内铺开当周全部人员/门店，
       名次按数值从第一名往下编 1..N（2026-12-07 用户需求：不再每周只留第 1 名）。 */
    const weeks = [...byWeek.entries()]
      .map(([key, w]) => ({
        key,
        week: w.week,
        date: w.date,
        order: w.order,
        blocks: INCENTIVE_ITEMS.filter((it) => w.blocks.has(it.key)).map((it) => {
          const all = [...w.blocks.get(it.key).byWho.values()];
          /* 整块都是 0（这周还没开始 / BI 还没结算）→ 不出人，只留一个占位行，
             避免一周几十行 0.00 把真实成绩淹掉（沿用 2026-11-30 的口径） */
          if (!all.some((x) => Number(x.value) > 0))
            return { key: it.key, label: it.label, kind: it.kind, rows: [] };
          /* 2026-12-07：名次改成「按数值从高到低自己编 1..N」，不再直接用 BI 的
             …_排名 列 —— 实测进行中的那一周 BI 会把 0 业绩的人并列到名次 3、把没数据
             的人留空，直接照用会出现「1,2,1,2,3,3…」这种跳号。BI 的名次只留作并列时的
             次要排序键（同为 0 的人按 BI 的先后），保证名次始终是干净的第一名往下排。 */
          all.sort((a, b) => b.value - a.value || a.rank - b.rank);
          return {
            key: it.key,
            label: it.label,
            kind: it.kind,
            rows: all.map((x, idx) => ({ rank: idx + 1, who: x.who, value: x.value })),
          };
        }),
      }))
      /* 周次降序（2026-12-07 第二次需求）：最新的一周排最上面，
         即「第三周 → 第二周 → 第一周」。没有日期的周（order=0）沉到最后。 */
      .sort((a, b) => {
        return b.order - a.order || weekNo(b.week) - weekNo(a.week);
      });
    /* ── 只保留「已经开始」的周（2026-11-30 用户需求）──────────────────────
       BI 三张周排名表会把活动全部周（当前 6 周）都返回，未来周的值全是 0，
       弹窗里排一长串没开始的周没有意义。今天在第 N 周就只出 1~N 周。
       判定用两种口径，任一通过即保留：
         ① 周起始日 ≤ 今天 —— BI「年周_时间」给的是该周的周一
            （实测 第1周=2026-11-30、第2周=12-07、第3周=12-14），最准；
         ② 周序号 ≤ 当前活动周 N —— N = ceil(活动第几天 ÷ 7)，
            只在 ① 拿不到日期时兜底（BI 哪天把年周_时间列去掉也不会误删）。
       周次解析不出数字的（BI 改了文案）一律保留，宁可多显示也不误删。 */
    const todayUTC = opts && opts.today;
    const maxWeek = opts && opts.maxWeek;
    const started = (w) => {
      if (w.order && todayUTC) return w.order <= todayUTC;
      const n = weekNo(w);
      return !n || !(maxWeek > 0) || n <= maxWeek;
    };
    const shownWeeks = weeks.filter(started);
    /* ── 当前周只留有数的人（2026-12-07 第三次需求）────────────────────────
       进行中的那一周刚开头，多数人 BI 给的还是 0，铺 15 行 0.00% 会把真实成绩淹掉。
       只对「最新的一周」生效（排序后 shownWeeks[0]，也就是包含今天的那周，因为
       上面 started 已经把没开始的周裁掉了）：各指标块把数值为 0 的行折叠掉，
       只留有数的人/门店，名次重新编 1..N（保持连续，不跳号）。
       历史周不动 —— 成绩已定，排名要看完整。
       ⚠ 整块全 0 的情况在构造 blocks 时已收成占位行（rows: []），这里过滤后若空了
       就沿用占位，不会出现「块被整个吃掉」的半截表格。 */
    if (shownWeeks.length) {
      shownWeeks[0].blocks.forEach((b) => {
        const keep = (b.rows || []).filter((x) => Number(x.value) > 0);
        if (keep.length) b.rows = keep.map((x, i) => ({ ...x, rank: i + 1 }));
      });
    }
    return {
      weeks: shownWeeks.map((w) => ({ week: w.week, date: w.date, blocks: w.blocks })),
      empty: !shownWeeks.some((w) => w.blocks.some((b) => b.rows.length)),
    };
  }

  /* 当前北京时间：页面跑在浏览器里，用本机时间 + 时区偏移换算，避免看的人时区不同导致活动窗口算错 */
  function cnNow() {
    const now = new Date();
    return new Date(now.getTime() + (480 + now.getTimezoneOffset()) * 60000);
  }

  /* ── 每日业绩完成率榜（2026-10-27 需求；2026-12-02 改为全部门店）─────────
     BI「门店每日数据」新增了「业绩目标 / 业绩完成率」两列，这里按天排出完成率榜，
     供「激励排名」弹窗左边那张表使用。2026-12-02 用户要求：不再只取前两名，
     每天把参与排名的门店全部列出，按完成率降序编名次 1..N。

     口径（用户明确指定，必须与外面曲线图同源，否则表里的数会和曲线对不上）：
       · 历史日 → 直接用「门店每日数据」的原生「业绩目标 / 实收金额 / 业绩完成率」；
       · 今日   → 每日表每天凌晨才抓一次、今天的格子不刷新，所以今日改用「门店数据」
                  表的实时「今日业绩」当实收（与曲线末尾那个点完全同源），
                  日目标取该店在每日表里最近一天的目标（BI 就是「总目标 ÷ 活动天数」，
                  实测逐店一致；取不到才退回 总目标 ÷ D），
                  完成率 = 今日实收 ÷ 日目标 × 100，前端重算。
     目标为 0 的店（BI 里的「医院」）算不出完成率，不参与排名。
     输出按日期降序（今天在最上），每天把参与排名的门店全部列出（完成率降序 1..N）。

     日期范围（2026-11-10 用户要求）：表里只出「BI 报表统计窗口」内的日期 ——
       起点 = 门店表「天数」反推出的活动首日（即 BI 报表里看到的第一天，当前 10-01），
       终点 = 今天。窗口之前的日期一律不出表。
     为什么要这层过滤：daily.json 的抓取起点是写死的 2026-08-15（见
       scripts/bi_api.py 的 DAILY_START，多留些历史给曲线兜底），所以 BI 每天会
       带回 8 月、9 月的行；曲线按窗口裁掉了，这张表以前没裁，弹窗往下滚就能
       看到 8/9 月的日期，和 BI 报表里对不上（2026-11-10 用户反馈）。
       ⚠ 别把这里改成「固定 10-01」：活动期是滚动的，起点必须跟着 BI 的「天数」走。 */
  function buildDailyTop2(dailyRaw, stores, D, start) {
    const rows = (dailyRaw && dailyRaw.rows) || [];
    const cols = (dailyRaw && dailyRaw.columns) || [];
    const revAlias = {}; // BI 名 → 页面名（医院 → 三级医院）
    Object.keys(CONFIG.aliases).forEach((k) => (revAlias[CONFIG.aliases[k]] = k));
    /* 列名按关键字找：BI 端改列名 / 加「_总和」后缀都不会把这张表弄断 */
    const colOf = (res, exclude) => {
      for (const re of res) {
        const c = cols.find((x) => re.test(String(x)) && !(exclude && exclude.test(String(x))));
        if (c) return c;
      }
      return null;
    };
    const cTime = colOf([/时间/, /日期/]);
    const cStore = colOf([/门店/]);
    const cTarget = colOf([/业绩目标/]);
    const cActual = colOf([/实收金额/, /实收/]);
    /* ⚠ 排除「业绩完成率_排名」这类名次列（BI 有先例：周排名表就多给了一列恒为 1.0 的名次） */
    const cRate = colOf([/业绩完成率/, /完成率/], /排名|名次/);
    /* 完成率口径：BI 每日表给的是百分数（198.65）。若哪天改成 0~1 小数，按整列最大值
       ≤10 判定后 ×100 —— 与 buildIncentive 同一套判别，不能逐值判断（1.663 这种会被误算）。 */
    const rateK = cRate ? (Math.max(...rows.map((r) => num(r[cRate])), 0) <= 10 ? 100 : 1) : 1;
    /* 统计窗口起点（活动首日，来自 BI 门店表「天数」）→ yyyymmdd 整数，和 day.num 同量纲。
       传空（理论上不会）时退化成 0 = 不过滤，宁可多显示也别把整张表清空。 */
    const startNum = start ? start.year * 10000 + start.month * 100 + start.day : 0;

    const dayOf = (s) => {
      const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(String(s == null ? "" : s));
      if (!m) return null;
      const y = +m[1],
        mo = +m[2],
        d = +m[3];
      return { y, m: mo, d, key: `${y}-${mo}-${d}`, num: y * 10000 + mo * 100 + d };
    };
    const days = new Map(); // key → { y,m,d,num,today,items[] }
    const put = (day, item) => {
      let box = days.get(day.key);
      if (!box) days.set(day.key, (box = { y: day.y, m: day.m, d: day.d, num: day.num, today: false, items: [] }));
      box.items.push(item);
      if (item.today) box.today = true;
      return box;
    };

    /* ① 历史日：门店每日数据的原生值 */
    const lastTarget = {}; // BI 门店名 → 最近一天的日目标（给今日行用）
    rows.forEach((r) => {
      const biName = cStore ? String(r[cStore] == null ? "" : r[cStore]).trim() : "";
      const day = dayOf(cTime ? r[cTime] : r["时间"]);
      if (!biName || !day) return;
      const target = num(cTarget ? r[cTarget] : r["业绩目标"]);
      const actual = num(cActual ? r[cActual] : r["实收金额"]);
      /* 记下该店日期最新那天的日目标 —— 每日表的日目标是稳定的，直接拿来当今日目标 */
      const prev = lastTarget[biName];
      if (target > 0 && (!prev || day.num >= prev.num)) lastTarget[biName] = { num: day.num, target };
      if (!(target > 0)) return; // 目标 0 → 算不出完成率，不参与排名
      let pct = cRate ? num(r[cRate]) * rateK : 0;
      if (!pct) pct = (actual / target) * 100; // BI 完成率为空时兜底自算
      put(day, { name: revAlias[biName] || biName, target, actual, pct, today: false });
    });

    /* ② 今日：门店表的实时「今日业绩」+ 重算完成率（与曲线末尾那个点同源） */
    const now = cnNow();
    const today = {
      y: now.getFullYear(),
      m: now.getMonth() + 1,
      d: now.getDate(),
    };
    today.key = `${today.y}-${today.m}-${today.d}`;
    today.num = today.y * 10000 + today.m * 100 + today.d;
    /* 今日整行以门店表为准：万一每日表里已经有今天（凌晨那次抓到了半天数据），
       直接丢掉，否则同一家店会出现两行、TOP2 被拆散。 */
    days.delete(today.key);
    (stores || []).forEach((s) => {
      const lt = lastTarget[s.biName];
      const target = lt && lt.target > 0 ? lt.target : s.targetBase > 0 ? (s.targetBase * 1e4) / D : 0;
      if (!(target > 0)) return; // 目标 0（医院）→ 不参与排名
      const actual = s.todayRev == null ? 0 : s.todayRev * 1e4; // 门店表今日业绩（万 → 元）
      put(today, { name: s.name, target, actual, pct: (actual / target) * 100, today: true });
    });

    /* 日期降序：今天在最上；同一天内完成率降序取前二。
       ⚠ 跳过「整日实收全为 0/空」的日期：BI 每日表里最新一天常常是空壳（当天还没结算，
       实测 10-26 全店实收都是空字符串），照画会显示成 0.00% 的两行，看着像业绩掉零。
       今日行例外 —— 它是门店表实时值，凌晨确实是 0 也要如实显示。
       ⚠ 再跳过「统计窗口起点之前」的日期（2026-11-10 用户要求）：BI 每日表从
       2026-08-15 起就有行，但看板的统计窗口是从活动首日（当前 10-01）开始，
       表和曲线的日期范围必须一致，否则弹窗里会冒出上个月、上上个月。
       今日行同样例外（它的 num 恒为今天，本来就在窗口内）。 */
    const out = [];
    [...days.values()]
      .sort((a, b) => b.num - a.num)
      .forEach((d) => {
        if (!d.today && d.num < startNum) return;
        if (!d.today && !d.items.some((it) => it.actual > 0)) return;
        out.push({
          date: `${d.y}年${d.m}月${d.d}日`,
          today: d.today,
          items: d.items
            .slice()
            .sort((a, b) => b.pct - a.pct || b.actual - a.actual) // 完成率降序，并列看实收
            .map((it, i) => ({ ...it, rank: i + 1 })),
        });
      });
    return { rows: out, empty: !out.length, hasToday: !!(out[0] && out[0].today) };
  }

  function buildModel(storesRaw, consultsRaw, doctorsRaw, chanRaws, dailyRaw, groupsRaw, rankRaws) {
    /* ── 活动进程（2026-11-02 需求：三处数值全部吃 BI「门店数据」首行）──
       总天数   → D = 「共 X 天」的天数，也是坐标轴长度 / 时间进度环的分母
       天数     → T = 「第 X 天」（活动第几天，第 1 天 = 活动首日）
       时间进度 → kpi.timePct，百分比直接取 BI 的值，不再前端自算 T/D
       BI 少列 / 值为空时逐个回退（D=31、T=28、百分比=T/D），老行为不变。 */
    const headRow = (storesRaw.rows && storesRaw.rows[0]) || {};
    const biTotalDays = Math.round(num(headRow["总天数"]));
    const D = biTotalDays > 0 ? biTotalDays : 31;
    /* 「天数」= 0 不是缺数据，而是「活动还没开始」—— 2026-11-30 的真实情况：
       BI 的每日业绩数据源换成 12 月后，门店表给的是 天数 0 / 总天数 41 / 时间进度 0。
       老写法 `Math.round(...) || 28` 把 0 当成缺列、回落到第 28 天，活动首日被反推成
       11-03，结果 11 月的历史数据全落进窗口，曲线和「每日业绩完成率」都显示成 11 月。
       现在只有「列不存在 / 空串」才回退 28 天，0 按第 1 天算（= 今天就是活动首日），
       等 BI 算出天数 1，窗口自然回到 12-01。 */
    const rawDays = headRow["天数"];
    const hasDays = rawDays !== "" && rawDays != null && !isNaN(+rawDays);
    const T = Math.min(D, Math.max(1, hasDays ? Math.round(+rawDays) : 28));
    /* 时间进度：BI 给的就是「天数 ÷ 总天数」的百分比（实测 33/46=71.74），直接用；
       缺列或空串时才退回自算，避免 BI 改版把这张卡打成 0%。 */
    const rawTimePct = headRow["时间进度"];
    const hasTimePct = rawTimePct !== "" && rawTimePct != null && !isNaN(+rawTimePct);
    const biTimePct = hasTimePct ? +rawTimePct : (T / D) * 100;
    /* ── 活动窗口（动态，2026-10-13 起）──
       用「今天(北京) − (T-1) 天」反推首日，活动跨月/跨年时页面自动跟着走。
       D 只用于坐标轴长度与「时间进度」环，与 BI「共 X 天」一致。 */
    const firstDate = cnNow();
    firstDate.setDate(firstDate.getDate() - (T - 1));
    const dayDates = [];
    for (let i = 0; i < D; i++) {
      const dt = new Date(firstDate.getTime());
      dt.setDate(firstDate.getDate() + i);
      dayDates.push({ y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate() });
    }
    const CAMPAIGN_START = {
      year: firstDate.getFullYear(),
      month: firstDate.getMonth() + 1,
      day: firstDate.getDate(),
    };

    /* ── 门店：目标/实收/完成率/初诊 全部来自 stores.json（单位元 → 万） ── */
    /* 「今日业绩」列：门店表新增的实时列(10 分钟一刷)。BI 里同时有"今日初诊",
       这里必须认准"业绩/实收/金额"关键字,否则会把初诊人数当成金额。
       找不到该列时 todayKey=null → 曲线今日点回退用 daily 当日值。 */
    const cols = storesRaw.columns || [];
    const todayKey =
      cols.find((c) => /今日/.test(String(c)) && /业绩|实收|金额/.test(String(c))) ||
      cols.find((c) => /今日/.test(String(c)) && !/到诊|初诊/.test(String(c)));
    /* 「今日初诊」列（2026-10-14 新增，给顶部「今日数据」卡用）：
       与今日业绩同理按关键字找列，避免写死列名在 BI 端改列名时断掉。 */
    const todayInitKey = cols.find(
      (c) => /今日/.test(String(c)) && /初诊/.test(String(c)),
    );
    /* 页面叫法 → BI 行的映射：原名优先，原名找不到再看别名（如 三级医院→医院）。
       biName 记下来给下面的曲线按 BI 名字取每日数据用。 */
    const byName = {};
    storesRaw.rows.forEach((r) => (byName[r["门店"]] = r));
    const rowOf = (n) => byName[n] || byName[CONFIG.aliases[n]] || null;
    const biNameOf = (n) => (byName[n] ? n : CONFIG.aliases[n] || n);
    const names = CONFIG.order.filter((n) => rowOf(n));
    // 已被 order 占用的 BI 名字（含别名命中的，如「医院」已被「三级医院」占用），
    // 否则 BI 里的「医院」会被当成"order 里没有的新店"再追加一次，弧段直接多出一段。
    const usedBi = new Set(names.map(biNameOf));
    storesRaw.rows.forEach((r) => {
      const raw = r["门店"];
      if (!names.includes(raw) && !usedBi.has(raw)) names.push(raw);
    });
    const stores = names.map((n) => {
      const r = rowOf(n);
      const ex = CONFIG.storeExtras[n] || {};
      return {
        id: n,
        name: n,
        biName: biNameOf(n), // BI 门店表里这家店的实际名字（可能与页面叫法不同）
        color: ex.color || "#d4af37",
        targetBase: num(r["业绩目标"]) / 1e4, // 万
        actual: num(r["实收金额"]) / 1e4, // 万
        revPct: num(r["业绩完成率"]), // %
        initBase: num(r["初诊目标"]), // 人
        initActual: num(r["初诊到诊"]), // 人
        initPct: num(r["初诊完成率"]), // %
        avgTicket: num(r["平均单体"]), // 平均单体（元，BI 原生列）
        /* 剩余四项（2026-10-12 起 BI 门店表原生列，单位已算好，直接取）：
           剩余业绩/剩余日均业绩（万、万/天），剩余初诊/剩余日均初诊（人、人/天）。
           天数/日均的分母口径由 BI 端决定，前端不重复计算。 */
        remainRev: num(r["剩余业绩"]),
        remainRevDaily: num(r["剩余日均业绩"]),
        remainInit: num(r["剩余初诊"]),
        remainInitDaily: num(r["剩余日均初诊"]),
        /* 今日业绩（万）：门店表的实时列，10 分钟一刷。
           daily.json 每天只在凌晨抓一次，今日那格会是 0/陈旧值，
           所以曲线最后一个点用这里覆盖，历史点仍来自 daily。 */
        todayRev: todayKey ? num(r[todayKey]) / 1e4 : null,
        todayInit: todayInitKey ? num(r[todayInitKey]) : 0, // 今日初诊（人）
        revisit: ex.revisit != null ? ex.revisit : 0, // 复诊到店率%（BI 无，手填）
      };
    });
    /* BI 之外的弧段（占位值）：BI 门店表里还没出现时才启用；
       将来 BI 正式纳入该门店 → 上面的 stores 已按真实数据建好，这里直接跳过。
       占位门店 BI 没有"平均单体"，tooltip 里显示 — */
    CONFIG.extraStores.forEach((s) => {
      if (rowOf(s.name)) return; // 原名或别名在 BI 里已有数据 → 占位让位给真实值
      stores.push({
        ...s,
        biName: s.name,
        avgTicket: null,
        todayRev: null, // BI 无此店 → 今日点仍走 daily
        remainRev: null, // 占位店无剩余指标 → tooltip 显示 —
        remainRevDaily: null,
        remainInit: null,
        remainInitDaily: null,
        actual: (s.targetBase * s.revPct) / 100,
        initActual: (s.initBase * s.initPct) / 100,
      });
    });
    /* 超出版式的店直接丢弃（汇总指标要按剩下的算，否则大屏数字和弧段对不上账） */
    const MAX_SEG = CONFIG.maxSegments || 6;
    if (stores.length > MAX_SEG) {
      const dropped = stores.slice(MAX_SEG).map((s) => s.name).join("、");
      console.warn(
        `[看板] BI 门店有 ${stores.length} 家，超出 ${MAX_SEG} 段版式，已忽略：${dropped}`,
      );
      stores.length = MAX_SEG;
    }

    /* ── 渠道：优先取"合计"行，没有才逐行求和（排除合计防重复计数） ── */
    const todayOf = (r) =>
      num(r["今日到诊_总和"] != null ? r["今日到诊_总和"] : r["今日到诊"]);
    const channels = CONFIG.channels.map((c) => {
      const rows = (chanRaws[c.file] && chanRaws[c.file].rows) || [];
      const sumRow = rows.find((r) => /合计/.test(String(r["门店"])));
      let target, cum, today;
      if (sumRow) {
        target = num(sumRow["总目标"]);
        cum = num(sumRow["总到诊"]);
        today = todayOf(sumRow);
      } else {
        target = cum = today = 0;
        rows.forEach((r) => {
          if (/合计/.test(String(r["门店"]))) return;
          target += num(r["总目标"]);
          cum += num(r["总到诊"]);
          today += todayOf(r);
        });
      }
      return {
        ...c,
        target,
        cum,
        today,
        rate: target ? (cum / target) * 100 : 0, // 累计完成率
        share: 0,
      };
    });
    const cumSum = channels.reduce((a, c) => a + c.cum, 0) || 1;
    channels.forEach((c) => (c.share = c.cum / cumSum));

    /* ── 市场各小组（BI「市场各小组数据」表）：业绩口径
       列名在 BI 端可能微调，统一按关键字找列，找不到就退化为 0（不写死列名）。
       注意「今日到诊」是人数、「今日业绩」是金额，两者都含"今日"，必须分开匹配。 */
    const gCols = (groupsRaw && groupsRaw.columns) || [];
    const gRows = (groupsRaw && groupsRaw.rows) || [];
    const pickCol = (re) => gCols.find((c) => re.test(String(c))) || null;
    const cHead = pickCol(/到诊人数|到诊/);
    const cTotal = pickCol(/总业绩/);
    const cToday = pickCol(/今日到诊/);
    const cRevToday = pickCol(/今日.*(业绩|实收|金额)/);
    /* 2026-11-30 需求：BI「市场各小组数据」新增「初诊目标 / 初诊完成率」两列。
       初诊目标 = 该组当月初诊人数目标（人）；初诊完成率 = 到诊 / 初诊目标。
       ⚠ BI 这一列给的是 0~1 的小数（和门店表、市场表的完成率同口径，界面上的
         0.0000 就是 0%），所以这里统一换成百分数存，前端直接用。 */
    const cInitTarget = pickCol(/初诊目标/);
    const cInitRate = pickCol(/初诊.*完成率|初诊率/);
    const groups = CONFIG.groups
      .map((g) => {
        const r = gRows.find((x) => String(x["所属部门"]).trim() === g.name);
        if (!r) return null;
        return {
          name: g.name,
          color: g.color,
          cum: cHead ? num(r[cHead]) : 0, // 到诊人数（人）
          total: (cTotal ? num(r[cTotal]) : 0) / 1e4, // 总业绩（元 → 万）
          today: cToday ? num(r[cToday]) : 0, // 今日到诊（人）
          revToday: cRevToday ? num(r[cRevToday]) : 0, // 今日业绩（元）
          initTarget: cInitTarget ? num(r[cInitTarget]) : 0, // 初诊目标（人）
          /* 初诊完成率（百分数）。≤10 视为 0~1 小数（1.161 → 116.1%）；
             大于 10 视为 BI 已经给了百分数（防止口径被改成 116.1 时放大 100 倍）。 */
          initRate:
            cInitRate && r[cInitRate] !== "" && r[cInitRate] != null
              ? (() => {
                  const n = num(r[cInitRate]);
                  return n <= 10 ? n * 100 : n;
                })()
              : null,
        };
      })
      .filter(Boolean);
    /* 条形宽度：该组总业绩占「参与展示的组」合计的比例 */
    const gRevSum = groups.reduce((a, g) => a + g.total, 0) || 1;
    groups.forEach((g) => (g.share = g.total / gRevSum));

    /* ── 顶部 chip 卡：按 CONFIG.channelCards 组装（渠道项 + 小组项）── */
    const chanByName = {};
    channels.forEach((c) => (chanByName[c.name] = c));
    const groupByName = {};
    groups.forEach((g) => (groupByName[g.name] = g));
    const channelCards = (CONFIG.channelCards || []).map((card) => ({
      target: card.target,
      items: card.items
        .map((it) => {
          if (it.channel && chanByName[it.channel]) {
            const c = chanByName[it.channel];
            return {
              kind: "channel",
              name: c.name,
              color: c.color,
              cum: c.cum, // 累计到诊（人）
              target: c.target, // 总目标（人）
              today: c.today, // 今日到诊（人）
              rate: c.rate, // 完成率 %
            };
          }
          if (it.group && groupByName[it.group]) {
            const g = groupByName[it.group];
            return {
              kind: "group",
              name: g.name,
              color: g.color,
              cum: g.cum,
              total: g.total,
              today: g.today,
              revToday: g.revToday,
              share: g.share,
              initTarget: g.initTarget, // 初诊目标（人）
              initRate: g.initRate, // 初诊完成率（百分数，null = BI 没这列 / 值空）
            };
          }
          return null;
        })
        .filter(Boolean),
    }));

    /* ── 咨询/医生排行：按实收金额降序；BI 无门店列。
       2026-10-15：不再截断 TOP7 —— 输出全部人员，由面板内部滚动查看
       （咨询 16 人、医生 38 人；榜单满 7 行后仍在同一容器内继续滚动）。
       2026-10-16：BI 里这列「业绩完成率」是 0~1 的小数，这里 ×100 存成百分数 pct
       （同时供排序、条形宽度、行尾百分比三处使用；三处必须同源，否则口径会打架）。
       原 tag 字段（取整字符串「44%」）已无引用，随行尾改用两位小数一并删除。
       这里仍按金额降序排一份「出厂顺序」，实际展示顺序由 main.js 的 RANK_MODE 决定。
       2026-10-26：BI「咨询数据」新增「平均单体」列（元），一并带进排行模型，
       供「健康顾问业绩」面板的第三个排序按钮（平均单体）使用。
       医生表没有该列 → num(undefined) = 0，医生面板不出这个按钮，也不受影响。
       同日再加「业绩目标」（万）—— 两块面板都有的原生列，供「目标」按钮使用。 ── */
    const rankAll = (rows, nameKey, amtKey) =>
      rows
        .map((r) => ({
          name: r[nameKey],
          pct: num(r["业绩完成率"]) * 100, // 百分数，如 44.4
          amount: num(r[amtKey]) / 1e4, // 万
          target: num(r["业绩目标"]) / 1e4, // 业绩目标（元 → 万）
          avgTicket: num(r["平均单体"]), // 平均单体（元，BI 原生列；医生表没有 → 0）
        }))
        .sort((a, b) => b.amount - a.amount);
    const staff = {
      consultants: rankAll(consultsRaw.rows, "咨询人员", "实收金额"),
      doctors: rankAll(doctorsRaw.rows, "医生", "医生业绩"),
    };

    /* ── 激励排名（2026-10-26 新增；2026-12-07 改成「每周全量 + 排名」）─────
       BI 的周排名表：
         门店数据-完成率排名(周)   → 门店 + 业绩完成率（每周全部门店）
         咨询数据-完成率排名(周)   → 咨询人员 + 业绩完成率 + 平均单体（每周全部咨询）
       2026-12-07 用户改了 BI 的数据集表格：两张表都按周返回全部行、并多了「…_排名」列。
       所以现在每周铺开当周全部人员/门店（原来只留第 1 名），块内按排名升序，
       周内分块顺序固定为 健康顾问完成率 / 健康顾问单体 / 机构周业绩。
       两张表都是可选表（scripts/fetch_data.py 的 OPTIONAL_TABLES）：缺任一张或整张为空
       都不报错，只是对应那块不出现；全缺时弹窗显示「暂无数据」。
       列名一律按关键字找（年周/周/行号、门店/咨询人员、完成率/平均单体），
       BI 端微调列名不会把这张表弄断。 */
    /* 第 2 个参数：今天（UTC 毫秒，用于按周起始日裁掉还没开始的周）
       + 当前是活动第几周 ceil(T/7)（周日期缺失时兜底）。
       T 已按 BI「天数」取过值（活动没开始时为 1 → 只显示第 1 周）。 */
    const cnToday = cnNow();
    const incentive = buildIncentive(rankRaws || {}, {
      today: Date.UTC(cnToday.getFullYear(), cnToday.getMonth(), cnToday.getDate()),
      maxWeek: Math.ceil(T / 7),
    });

    /* 每日业绩完成率 TOP2（2026-10-27 需求）：每日表取历史、门店表补今日，
       结果挂在「激励排名」弹窗左边的表格上。详见 buildDailyTop2 的注释。
       第 4 个参数 = 统计窗口起点（活动首日），表里只出这个日期之后的行，
       与曲线、时间进度同一口径（2026-11-10 用户要求：日期跟着 BI 报表走）。 */
    const dailyTop2 = buildDailyTop2(dailyRaw, stores, D, CAMPAIGN_START);

    /* ── 每日实收（动态活动窗口）：daily.json 时间形如"2026年10月13日"，元 → 万。
       按下标 = 该日期距活动首日的天数入列；窗口外的日期（如 BI 里更早的历史）直接忽略。
       这样 10 月、11 月…只要 BI「天数」列更新，曲线自动跟着走，不用改代码。 */
    const per = {};
    const dayIdx = (y, m, d) =>
      Math.round(
        (Date.UTC(y, m - 1, d) -
          Date.UTC(CAMPAIGN_START.year, CAMPAIGN_START.month - 1, CAMPAIGN_START.day)) /
          86400000,
      );
    (dailyRaw.rows || []).forEach((r) => {
      const m = /(\d+)年(\d+)月(\d+)日/.exec(String(r["时间"]));
      if (!m) return;
      const i = dayIdx(+m[1], +m[2], +m[3]);
      if (i < 0 || i >= D) return;
      (per[r["门店"]] = per[r["门店"]] || {})[i] = num(r["实收金额"]) / 1e4;
    });
    const byId = {};
    const all = new Array(T).fill(0);
    /* has[i] = 第 i 天在 daily.json 里到底有没有行（2026-10-20 新增）。
       以前「没抓到」和「当天业绩为 0」在数组里都是一样的 0，趋势图看不出区别：
       10-19 daily 没抓到 → 曲线画成 0，看着像当天一分钱没收。
       记下每天的存在性，让 tooltip 能显示「暂无数据」、并在缺失点画空心标记。 */
    const has = new Array(T).fill(false);
    stores.forEach((s) => {
      // 按 BI 里的真实店名取每日数据（页面叫「三级医院」但 BI 叫「医院」时也能取到）
      const m = per[s.biName || s.name] || {};
      const arr = [];
      for (let i = 0; i < T; i++) {
        if (m[i] != null) has[i] = true;
        arr.push(m[i] || 0);
      }
      /* 今日点（下标 T-1）用门店表实时「今日业绩」覆盖：
         daily.json 已改为每天凌晨抓一次，白天它的今日格不刷新。
         找不到该列时 s.todayRev 为 null → 保持 daily 原值，不写 0。
         2026-10-18 修正：BI 门店表「今日业绩」经常整列为 0（当天还没结算/未刷新），
         直接覆盖会把 daily 里已经存在的今日实收抹成 0，曲线末尾凭空掉到 0。
         改为取两者较大值 —— 只有实时列确实更大（更及时）时才覆盖。 */
      if (s.todayRev != null && s.todayRev > arr[T - 1]) {
        arr[T - 1] = s.todayRev;
        has[T - 1] = true; // 今日点来自门店表实时列，也算「有数据」
      }
      byId[s.id] = arr;
      for (let i = 0; i < T; i++) all[i] += arr[i];
    });

    /* ── 汇总指标 ── */
    const totalBase = stores.reduce((a, s) => a + s.targetBase, 0);
    const totalRev = stores.reduce((a, s) => a + s.actual, 0);
    const totalInitBase = stores.reduce((a, s) => a + s.initBase, 0);
    const totalInit = stores.reduce((a, s) => a + s.initActual, 0);
    /* 「今日数据」卡（2026-10-14 新增）：今日初诊（人）/ 今日业绩（万）
       = 门店表各店求和；todayRev 为 null（找不到列）时按 0 计。 */
    const totalTodayInit = stores.reduce((a, s) => a + (s.todayInit || 0), 0);
    const totalTodayRev = stores.reduce((a, s) => a + (s.todayRev || 0), 0);
    const kpi = {
      timePct: biTimePct,
      revPct: totalBase ? (totalRev / totalBase) * 100 : 0,
      initPct: totalInitBase ? (totalInit / totalInitBase) * 100 : 0,
      avgTicket: totalInit ? (totalRev * 1e4) / totalInit : 0,
      todayInit: totalTodayInit,
      todayRev: totalTodayRev,
    };
    const model = {
      stores,
      totalRev,
      totalInit,
      totalBase,
      totalInitBase,
      kpi,
      channels,
      channelCards,
      staff,
      daily: { byId, all, has },
      /* 激励排名（2026-10-26）：三张周排名表并出来的榜单，供「激励排名」弹窗渲染 */
      incentive,
      /* 每日业绩完成率 TOP2（2026-10-27）：弹窗左边那张「时间/门店/排名/目标/实收/完成率」表 */
      dailyTop2,
      /* 原始表（2026-10-14 新增）：给「更多」弹窗渲染明细表格用，
         每次心跳随模型整体替换，弹窗打开时拿到的永远是最新值。 */
      tables: {
        web: chanRaws.web,
        referral: chanRaws.referral,
        market: chanRaws.market,
        groups: groupsRaw,
      },
    };
    return {
      campaign: {
        year: CAMPAIGN_START.year,
        month: CAMPAIGN_START.month,
        monthDays: D,
        today: T,
        days: dayDates, // 第 i 天对应的真实日期，页面据此画 X 轴与 tooltip
      },
      sprintK: CONFIG.sprintK,
      stores,
      channels,
      channelCards,
      groups,
      staff,
      daily: { byId, all, has },
      totals: { totalBase, totalRev, totalInitBase, totalInit, totalTodayInit, totalTodayRev },
      kpi,
      model,
      updatedAt: "",
    };
  }

  const TABLES = ["stores", "consults", "doctors", "web", "market", "referral", "market_groups", "daily"];
  /* 可选表（2026-10-26）：激励排名弹窗用的三张周排名表。
     ⚠ 千万不能混进上面的 TABLES —— TABLES 里任何一张取不到都会让整页取数失败（白屏），
     这三张只是弹窗的锦上添花，取不到就当空榜单处理（弹窗显示「暂无数据」）。 */
  const OPT_TABLES = ["store_rank_week", "consult_rank_week", "consult_ticket_week"];

  /* 可选表的安全取数：404 / 网络错误都返回 null，绝不抛错 */
  async function fetchOptional(file) {
    try {
      return await fetchJSON(file);
    } catch (e) {
      console.warn(`[看板] 可选表 ${file}.json 取不到（弹窗会显示暂无数据）`, e.message || e);
      return null;
    }
  }

  /* 取 8 张表（2026-10-15）：优先读 CI 合并好的 bundle.json —— 1 个请求而不是 8 个。
     这是给「同一办公室多人同时刷新」降限流风险用的。
     bundle 不存在 / 不完整时自动回退到逐个抓，老数据目录仍保留着，兼容没有 bundle 的部署。 */
  async function loadAllTables() {
    try {
      const b = await fetchJSON("bundle");
      if (b && TABLES.every((t) => b[t]))
        return [
          ...TABLES.map((t) => b[t]),
          ...OPT_TABLES.map((t) => b[t] || null), // bundle 里没有这三张 → null
        ];
      console.warn("bundle.json 不完整，回退逐个抓取");
    } catch (e) {
      console.warn("bundle.json 取数失败，回退逐个抓取", e);
    }
    const required = await Promise.all(TABLES.map((t) => fetchJSON(t)));
    const optional = await Promise.all(OPT_TABLES.map((t) => fetchOptional(t)));
    return [...required, ...optional];
  }

  async function loadDashboardData() {
    const [
      storesRaw,
      consultsRaw,
      doctorsRaw,
      webRaw,
      marketRaw,
      referralRaw,
      groupsRaw,
      dailyRaw,
      storeRankRaw,
      consultRankRaw,
      ticketRankRaw,
    ] = await loadAllTables();
    const out = buildModel(
      storesRaw,
      consultsRaw,
      doctorsRaw,
      { web: webRaw, market: marketRaw, referral: referralRaw },
      dailyRaw,
      groupsRaw,
      { store: storeRankRaw, consult: consultRankRaw, ticket: ticketRankRaw },
    );
    out.updatedAt = [
      storesRaw,
      consultsRaw,
      doctorsRaw,
      webRaw,
      marketRaw,
      referralRaw,
      groupsRaw,
      dailyRaw,
    ]
      .map((j) => (j && j.updated_at) || "")
      .sort()
      .pop();
    return out;
  }

  global.loadDashboardData = loadDashboardData;
})(window);
