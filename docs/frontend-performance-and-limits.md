# Frontend Performance, Request Optimization & Free-Tier Reliability

## 1. Hosting Architecture & Free-Tier Assumptions
- **Frontend Hosting:** Vercel Free plan (Edge CDN distribution of static assets and Next.js 15 server-rendered route handlers).
- **Backend Communication:** REST API hosted on Railway Free tier (`https://prime-view-backend...`).
- **Database / Auth / Storage:** Supabase Free tier (PostgreSQL, Supabase Storage, stateless JWTs).
- **Critical Realities of the Free Tier:**
  - Vercel's Edge CDN fast-serves HTML/JS chunks, but **Vercel Free does not eliminate backend API or database bottlenecks**.
  - Railway Free is limited in CPU cycles and RAM.
  - Supabase Free limits database connections (60 client maximum across the transaction pooler).
  - Unbounded client-side polling or non-debounced keystroke requests will rapidly exhaust backend connection slots and rate limit pools.

---

## 2. Inspecting Browser Network Behavior & Initial Render
To verify that frontend request hygiene is operating as intended:
1. Open **Chrome/Edge DevTools** (`F12` or `Ctrl+Shift+I`).
2. Navigate to the **Network** tab.
3. Check **Disable cache** and filter by **Fetch/XHR**.
4. Observe the initial page render:
   - **Initial Dashboard Render:** Only 2 foreground API requests are required (`/api/me/profile` and `/api/me/plots`).
   - Secondary queries (ledger statements, document galleries, historical payment logs) load on demand or during Lane 2 idle time.
   - **Duplicate Request Elimination:** Shared requests triggered concurrently by multiple mounting subcomponents are deduplicated at the promise layer.

---

## 3. Request Optimization Guidelines

### A. Debounced Search Behavior (`useDebouncedSearch`)
- **Debounce Window:** 300ms (configured within the safe 250–400ms target).
- **Minimum Character Length:** 2 characters. Typing a single character (e.g., `'a'`) does not trigger a database query. Clearing the input (`''`) immediately cancels or resets the search query.
- **Superseded Search Cancellation:** Uses `AbortController` combined with request sequence IDs (`seqId`). If a user types `'Hassan'`, pauses for 250ms, and then types `'Mashwani'`, the first request is aborted in flight. If the server response for `'Hassan'` arrives late, it is discarded so it can never overwrite the newer `'Mashwani'` results.
- **States Provided:** Distinct UI states for `loading` (spinner), `error` (safe alert), `hasSearched`, and `isEmpty` (empty table banner).

### B. Table & Server-Side Pagination Behavior
- **Bounded Page Sizes:** Default page size is 25 records; absolute ceiling is 100 records per page.
- **No Unbounded Dumps:** The frontend never requests or renders thousands of plot, payment, or customer records in a single unpaginated JSON array.
- **Filter Stability:**
  - Navigating pages (e.g., page 1 to 2) preserves active status and search filters.
  - Changing a filter (e.g., switching from `'All'` to `'Suspended'`) safely resets the page counter to 1 to prevent empty out-of-bounds pages.

### C. Polling & Background Refresh Coordination (`useSmartPolling`)
- **30-Second Refresh Cycle:** Required status updates (e.g. pending receipts, reservations) refresh automatically in the background.
- **Randomized Jitter Spread:** An artificial jitter of $\pm 2,000\text{ ms}$ (28s to 32s interval) is applied to every cycle. This prevents hundreds of connected clients from synchronizing into a single simultaneous thundering-herd refresh spike.
- **Tab Visibility Awareness:**
  - When the browser tab is hidden (`document.visibilityState === 'hidden'`), polling timers pause and active refresh requests are aborted.
  - When the user switches back to the tab (`document.visibilityState === 'visible'`), a fresh poll is immediately executed and the timer resumes.
- **Concurrency Guard:** If a 30-second background poll is still running over high latency, overlapping polling ticks are dropped to prevent request buildup.

---

## 4. Concurrent Users vs. Requests Per Second

### The 10,000 User Myth
It is common for teams to assume that if a free database can store 10,000 rows, it can handle "10,000 concurrent active users". The mathematics prove why this is impossible on free-tier infrastructure without dedicated scaling:

$$10,000 \text{ users active on dashboard} \div 30 \text{ seconds polling interval} = 333.33 \text{ refresh triggers / second}$$
$$333.33 \text{ triggers} \times 5 \text{ API calls / refresh} \approx 1,666.67 \text{ HTTP requests / second}$$

1. **Free-Tier Limits:** A single Railway Free container and Supabase Free pooler can sustain approximately **30 to 80 requests/second**.
2. **Result of 1,666 req/s:** Without horizontal scaling, Redis caching, and connection pooling, 10,000 active polling users will immediately exhaust the 5 database connections, generate hundreds of `P2024` connection timeouts, and trigger global HTTP 429 rate limit responses.
3. **Capacity Claim Requirement:** Any claim of supporting 10,000 concurrent active users is strictly invalid unless demonstrated via an isolated, credential-safe staging load test.
