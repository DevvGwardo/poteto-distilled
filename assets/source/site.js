// Filters, search, copy and explain toggles. Progressive: the page reads
// without any of it.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // sticky nav line
  const nav = $(".nav");
  addEventListener("scroll", () => nav.classList.toggle("stuck", scrollY > 8), { passive: true });

  // filter + search
  const cards = $$("[data-grid] .card");
  const chips = $$(".chip");
  const search = $("[data-search]");
  const empty = $(".empty");
  let cat = "all";
  const apply = () => {
    const q = (search?.value || "").trim().toLowerCase();
    let n = 0;
    for (const c of cards) {
      const okCat = cat === "all" || c.dataset.cat === cat;
      const okQ = !q || c.dataset.text.includes(q) || c.querySelector("h3").textContent.toLowerCase().includes(q);
      const show = okCat && okQ;
      c.hidden = !show;
      if (show) n++;
    }
    if (empty) empty.hidden = n > 0;
  };
  chips.forEach((b) =>
    b.addEventListener("click", () => {
      chips.forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      cat = b.dataset.filter;
      apply();
    }),
  );
  search?.addEventListener("input", apply);

  // copy
  const copy = async (text, btn) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const old = btn.textContent;
    btn.textContent = "Copied";
    btn.classList.add("done");
    setTimeout(() => {
      btn.textContent = old;
      btn.classList.remove("done");
    }, 1400);
  };
  document.addEventListener("click", (e) => {
    const d = e.target.closest("[data-download]");
    if (d) {
      // The static host serves .md as text/markdown, which browsers open inline;
      // `download` may also be ignored cross-origin. Fetch and save a blob instead.
      e.preventDefault();
      fetch(d.getAttribute("href"))
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          const a = Object.assign(document.createElement("a"), { href: url, download: d.dataset.download });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        })
        .catch(() => window.open(d.getAttribute("href"), "_blank", "noopener"));
      return;
    }
    const b = e.target.closest("[data-copy]");
    if (b) return copy(b.dataset.copy, b);
    const t = e.target.closest("[data-copy-target]");
    if (t) {
      const src = $(t.dataset.copyTarget);
      const full = src?.querySelector("[data-md]")?.dataset.md;
      return copy(full || (src ? src.innerText : ""), t);
    }
    const m = e.target.closest("[data-more]");
    if (m) {
      const box = m.closest(".card").querySelector(".card-insight");
      const open = m.getAttribute("aria-expanded") === "true";
      m.setAttribute("aria-expanded", String(!open));
      m.textContent = open ? "Explain" : "Close";
      box.hidden = open;
    }
  });

  // count-up stats
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((en) => {
          if (!en.isIntersecting) return;
          const el = en.target;
          io.unobserve(el);
          const to = Number(el.dataset.count || 0);
          const t0 = performance.now();
          const step = (t) => {
            const k = Math.min(1, (t - t0) / 900);
            el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString();
            if (k < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      { threshold: 0.4 },
    );
    $$("[data-count]").forEach((el) => io.observe(el));
  }
})();
