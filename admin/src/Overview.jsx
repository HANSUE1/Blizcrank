import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { request, money } from "./api.js";

// The overview: takings and sales for a chosen span, each figure against the span before it.
// One range control scopes every figure and chart on the screen, so the numbers always agree.

const RANGES = [[7, "7 days"], [30, "30 days"], [84, "12 weeks"]];
const SERIES = [
  ["collectedCents", "Collected", "var(--data-1)"],
  ["toCollectCents", "To collect", "var(--data-2)"],
];

const compactPeso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact", maximumFractionDigits: 1 });
const count = new Intl.NumberFormat("en-PH");
const dayLabel = (key, withYear = false) => new Date(`${key}T00:00:00+08:00`)
  .toLocaleDateString("en-PH", { month: "short", day: "numeric", ...(withYear && { year: "numeric" }), timeZone: "Asia/Manila" });
const spanLabel = (c) => (c.from === c.to ? dayLabel(c.from) : `${dayLabel(c.from)} to ${dayLabel(c.to)}`);

// Round, even axis steps: 1, 2 or 5 times a power of ten, with the top tick above the largest value.
function axis(max, ticks = 4) {
  if (max <= 0) return { top: 1, step: 1, values: [0] };
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const top = Math.ceil(max / step) * step + (max % step === 0 ? step : 0);
  return { top, step, values: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

function useWidth(ref) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

// ---- figures ------------------------------------------------------------------------------

// Every figure here is better when it rises, so a rise is good and a fall is bad.
function Delta({ now, before, format, days }) {
  const window = `vs previous ${days === 84 ? "12 weeks" : `${days} days`}`;
  if (!before) return <p className="delta">{now ? `+${format(now)} (new)` : "No change"} <span className="faint">{window}</span></p>;
  const change = (now - before) / before;
  if (Math.abs(change) < 0.005) return <p className="delta">No change <span className="faint">{window}</span></p>;
  const pct = `${change > 0 ? "+" : "−"}${Math.abs(change * 100).toFixed(Math.abs(change) < 0.1 ? 1 : 0)}%`;
  return <p className="delta"><span className={change > 0 ? "up" : "down"}>{pct}</span> <span className="faint">{window}</span></p>;
}

function Figures({ stats }) {
  const { totals: t, previous: p, days } = stats;
  const avg = (s) => (s.orders ? Math.round(s.revenueCents / s.orders / 100) * 100 : 0); // to the whole peso
  const cells = [
    ["Takings", t.revenueCents, p.revenueCents, money, true],
    ["Orders", t.orders, p.orders, (n) => count.format(n)],
    ["Average order", avg(t), avg(p), money],
    ["Units sold", t.units, p.units, (n) => count.format(n)],
  ];
  return (
    <section className="panel figures" aria-label="Figures for this span">
      {cells.map(([label, now, before, format, lead]) => (
        <div key={label} className="figure">
          <p className="faint">{label}</p>
          <p className={lead ? "value lead" : "value"}>{format(now)}</p>
          <Delta now={now} before={before} format={format} days={days} />
        </div>
      ))}
    </section>
  );
}

// ---- takings: stacked columns per day or week ---------------------------------------------------

function Tooltip({ tip }) {
  if (!tip) return null;
  return (
    <div className="tooltip" style={{ left: tip.x, top: tip.y }} role="presentation">
      <p className="faint">{tip.title}</p>
      {tip.rows.map(([label, value, color]) => (
        <p key={label} className="tip-row">
          {color && <span className="key" style={{ background: color }} />}
          <strong>{value}</strong> <span className="faint">{label}</span>
        </p>
      ))}
    </div>
  );
}

function TakingsChart({ columns, step }) {
  const box = useRef(null);
  const width = useWidth(box);
  const [active, setActive] = useState(null);
  const H = 300, top = 12, bottom = 28, left = 56, right = 8;
  const plotW = Math.max(0, width - left - right), plotH = H - top - bottom;
  const totals = columns.map((c) => c.collectedCents + c.toCollectCents);
  const { top: yTop, values: ticks } = axis(Math.max(...totals));
  const band = plotW / columns.length;
  const barW = Math.min(24, band * 0.64);
  const y = (v) => top + plotH - (v / yTop) * plotH;
  // up to 7 date labels on one step, never closer than 72px, the first and last held inside the plot
  const every = Math.ceil(columns.length / Math.max(2, Math.min(7, Math.floor(plotW / 72))));
  const labelled = columns.map((_, i) => i).filter((i) => (columns.length - 1 - i) % every === 0);

  function tipFor(i) {
    const c = columns[i];
    return {
      x: Math.max(90, Math.min(width - 90, left + band * i + band / 2)), // the tooltip stays inside the card
      y: y(totals[i]),
      title: step === 1 ? dayLabel(c.from) : spanLabel(c),
      rows: [["Total", money(totals[i])], ...SERIES.map(([k, label, color]) => [label, money(c[k]), color])],
    };
  }

  // Arrow keys step through the columns from the latest; Home and End jump to either end.
  function onKey(e) {
    const last = columns.length - 1;
    const next = { ArrowLeft: (a) => a - 1, ArrowRight: (a) => a + 1, Home: () => 0, End: () => last }[e.key];
    if (!next) return;
    e.preventDefault();
    setActive((a) => Math.max(0, Math.min(last, a === null ? last : next(a))));
  }

  return (
    <div className="chart" ref={box}>
      {width > 0 && (
        <svg width={width} height={H} role="img" tabIndex={0} onKeyDown={onKey} onBlur={() => setActive(null)}
          aria-label={`Takings ${step === 1 ? "per day" : "per week"}, ${spanLabel({ from: columns[0].from, to: columns.at(-1).to })}. Use the arrow keys to read each ${step === 1 ? "day" : "week"}.`}
          onPointerLeave={() => setActive(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line className={v === 0 ? "baseline" : "grid"} x1={left} x2={width - right} y1={y(v)} y2={y(v)} />
              <text className="tick" x={left - 10} y={y(v)} dy="0.32em" textAnchor="end">{compactPeso.format(v / 100)}</text>
            </g>
          ))}
          {columns.map((c, i) => {
            const x = left + band * i + (band - barW) / 2;
            let base = 0;
            const parts = SERIES.map(([k, , color]) => ({ v: c[k], color })).filter((s) => s.v > 0);
            return (
              <g key={c.from} className={active === i ? "col is-active" : "col"}>
                {parts.map((s, n) => {
                  const y0 = y(base), y1 = y(base + s.v);
                  base += s.v;
                  const gap = n > 0 ? 2 : 0; // a 2px seam of the surface between segments
                  const h = Math.max(0, y0 - y1 - gap);
                  const r = n === parts.length - 1 ? Math.min(4, h, barW / 2) : 0; // round the data end only
                  const yb = y0 - gap;
                  return <path key={n} fill={s.color} d={`M${x},${yb} V${yb - h + r} Q${x},${yb - h} ${x + r},${yb - h} H${x + barW - r} Q${x + barW},${yb - h} ${x + barW},${yb - h + r} V${yb} Z`} />;
                })}
                <rect className="hit" x={left + band * i} y={top} width={band} height={plotH} onPointerEnter={() => setActive(i)} />
              </g>
            );
          })}
          {labelled.map((i) => (
            <text key={i} className="tick" y={H - 8} x={left + band * i + band / 2}
              textAnchor={i === 0 ? "start" : i === columns.length - 1 ? "end" : "middle"}
              dx={i === 0 ? -band / 2 + 2 : i === columns.length - 1 ? band / 2 - 2 : 0}>
              {dayLabel(columns[i].from)}
            </text>
          ))}
        </svg>
      )}
      <Tooltip tip={active !== null ? tipFor(active) : null} />
    </div>
  );
}

// ---- sales: units by category, ranked ---------------------------------------------------------------

function SalesBars({ categories }) {
  const [active, setActive] = useState(null);
  const max = Math.max(1, ...categories.map((c) => c.units));
  return (
    <ol className="bars" onPointerLeave={() => setActive(null)}>
      {categories.map((c, i) => (
        <li key={c.name} tabIndex={0} onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
          aria-label={`${c.name}: ${count.format(c.units)} units, ${money(c.revenueCents)}`}>
          <span className="bar-name">{c.name}</span>
          <span className="bar-track">
            <span className="bar" style={{ width: `${(c.units / max) * 100}%` }} />
            <span className="bar-value">{count.format(c.units)}</span>
          </span>
          {active === i && (
            <span className="tooltip bar-tip" role="presentation">
              <span className="tip-row"><strong>{count.format(c.units)}</strong> <span className="faint">units</span></span>
              <span className="tip-row"><strong>{money(c.revenueCents)}</strong> <span className="faint">in sales</span></span>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

// ---- the screen -------------------------------------------------------------------------------------

function Card({ title, sub, legend, table, children }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="panel card" aria-label={title}>
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          {sub && <p className="faint">{sub}</p>}
        </div>
        {legend && !asTable && <ul className="legend">{legend.map(([label, color]) => <li key={label}><span className="swatch" style={{ background: color }} />{label}</li>)}</ul>}
        <button type="button" className="btn text" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>{asTable ? "Show chart" : "Show table"}</button>
      </header>
      {asTable ? table : children}
    </section>
  );
}

export default function Overview({ onCount, onOpenOrders }) {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setLoading(true);
    request(`/api/orders/stats?days=${days}`)
      .then((s) => { if (live) { setStats(s); setError(""); onCount(s.toFulfil); } })
      .catch((err) => live && setError(`Couldn't load the figures: ${err.message}`))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [days, onCount]);

  const unit = stats?.step === 7 ? "week" : "day";
  const empty = stats && stats.totals.orders === 0;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Overview</h1>
          <p className="sub">{stats ? `${dayLabel(stats.from)} to ${dayLabel(stats.to, true)}, Manila time. Cancelled and refunded orders are left out.` : "Takings and sales"}</p>
        </div>
        {stats?.toFulfil > 0 && (
          <button type="button" className="btn primary" onClick={onOpenOrders}>
            {stats.toFulfil} {stats.toFulfil === 1 ? "order" : "orders"} to fulfil
          </button>
        )}
      </div>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Span">
          {RANGES.map(([d, label]) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{label}</button>
          ))}
        </div>
      </div>

      <p role="alert" className="notice bad">{error}</p>

      {stats && (
        <div className={loading ? "overview is-loading" : "overview"} aria-busy={loading}>
          <Figures stats={stats} />

          <Card
            title="Takings"
            sub={`Per ${unit}, order totals with VAT and shipping`}
            legend={SERIES.map(([, label, color]) => [label, color])}
            table={(
              <div className="table-wrap"><table>
                <thead><tr><th>{unit === "day" ? "Day" : "Week"}</th><th className="num">Collected</th><th className="num">To collect</th><th className="num">Total</th></tr></thead>
                <tbody>{stats.columns.map((c) => (
                  <tr key={c.from}><td className="name">{spanLabel(c)}</td><td className="num" data-label="Collected">{money(c.collectedCents)}</td><td className="num" data-label="To collect">{money(c.toCollectCents)}</td><td className="num" data-label="Total">{money(c.collectedCents + c.toCollectCents)}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          >
            <TakingsChart columns={stats.columns} step={stats.step} />
            {empty && <p className="chart-empty muted">No orders in this span yet.</p>}
          </Card>

          <Card
            title="Units sold by category"
            sub="Each product counts in the category it sits in today"
            table={(
              <div className="table-wrap"><table>
                <thead><tr><th>Category</th><th className="num">Units</th><th className="num">Sales</th></tr></thead>
                <tbody>{stats.categories.map((c) => (
                  <tr key={c.name}><td className="name">{c.name}</td><td className="num" data-label="Units">{count.format(c.units)}</td><td className="num" data-label="Sales">{money(c.revenueCents)}</td></tr>
                ))}</tbody>
              </table>{!stats.categories.length && <p className="empty">Nothing sold in this span yet.</p>}</div>
            )}
          >
            {stats.categories.length ? <SalesBars categories={stats.categories} /> : <p className="chart-empty muted">Nothing sold in this span yet.</p>}
          </Card>
        </div>
      )}
    </>
  );
}
