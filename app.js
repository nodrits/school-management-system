
      "use strict";
      /* ================= Supabase (PostgREST) ================= */
      var SUPA_URL = "https://qkjgagasfypbeqnyrdzu.supabase.co";
      var SUPA_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFramdhZ2FzZnlwYmVxbnlyZHp1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQzMzA0NDQsImV4cCI6MjEwOTkwNjQ0NH0.KMHPKMHMFf84v1xoVJ2stfwaXbLuYCvXkDm1R-z18es";

      function api(path, opts) {
        opts = opts || {};
        var headers = {
          "apikey": SUPA_KEY,
          "Authorization": "Bearer " + SUPA_KEY,
          "Content-Type": "application/json"
        };
        if (opts.prefer) headers["Prefer"] = opts.prefer;
        return fetch(SUPA_URL + "/rest/v1/" + path, {
          method: opts.method || "GET",
          headers: headers,
          body: opts.body ? JSON.stringify(opts.body) : undefined
        }).then(function (r) {
          if (!r.ok) {
            return r.text().then(function (t) { throw new Error("Database error " + r.status + ": " + t.slice(0, 180)); });
          }
          return r.status === 204 ? null : r.json().catch(function () { return null; });
        });
      }
      function loadTable(name, query) {
        return api(name + "?" + (query || "select=*"));
      }

      /* ================= state ================= */
      var DB = { settings: null, students: [], teachers: [], classes: [], payments: [], attendance: [], marks: [], behaviour: [] };
      var route = { name: "home", param: null };
      var ui = {
        studentQuery: "", studentClass: "All", studentStatus: "Active",
        attClass: null, attDate: todayStr(),
        feeQuery: "", feeClass: "All",
        teacherClass: null, certStudent: null, certKind: "character",
        reportStudent: null, marksStudent: null, behStudent: null,
        warnTab: "attendance"
      };
      var mode = localStorage.getItem("sms-mode") || "principal"; // principal | teacher
      var teacherOwnClass = localStorage.getItem("sms-teacher-class") || "";

      function todayStr() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

      /* ================= helpers ================= */
      function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
      function fmtRs(n) { n = Math.round(Number(n) || 0); return "Rs " + n.toLocaleString("en-IN"); }
      function fullName(s) { return ((s.first_name || "") + " " + (s.last_name || "")).trim(); }
      function initials(name) { var p = String(name || "?").trim().split(/\s+/); return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase(); }
      function avatarColor(name) { var h = 0; name = String(name || ""); for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360; return "hsl(" + h + ", 42%, 38%)"; }
      function avatarHtml(name, size) { return '<div class="avatar" style="background:' + avatarColor(name) + (size ? ";width:" + size + "px;height:" + size + "px" : "") + '">' + esc(initials(name)) + "</div>"; }
      function fmtDate(d) { if (!d) return "—"; var p = String(d).split("-"); if (p.length !== 3) return esc(d); var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]; return p[2] + " " + months[Number(p[1]) - 1] + " " + p[0]; }
      function studentById(id) { for (var i = 0; i < DB.students.length; i++) if (DB.students[i].id === id) return DB.students[i]; return null; }
      function teacherById(id) { for (var i = 0; i < DB.teachers.length; i++) if (DB.teachers[i].id === id) return DB.teachers[i]; return null; }
      function classByName(n) { for (var i = 0; i < DB.classes.length; i++) if (DB.classes[i].name === n) return DB.classes[i]; return null; }
      function sortedClasses() { return DB.classes.slice().sort(function (a, b) { return (a.sort_order || 99) - (b.sort_order || 99); }); }
      function classTeacherName(className) { var c = classByName(className); if (!c || !c.teacher_id) return "Not assigned"; var t = teacherById(c.teacher_id); return t ? t.name : "Not assigned"; }
      function isTeacherMode() { return mode === "teacher"; }
      function visibleStudents() {
        var list = DB.students.slice();
        if (isTeacherMode() && teacherOwnClass) list = list.filter(function (s) { return s.class_name === teacherOwnClass; });
        return list;
      }

      /* ================= fees ================= */
      function feeStructure() { return (DB.settings && DB.settings.fee_structure) || { tuition: {}, books: 0, lunch: 0, transport: 0, sibling_discount: 10 }; }
      function feeFor(s) {
        var fs = feeStructure();
        var tuition = Number((fs.tuition || {})[s.class_name] || 0);
        var books = s.uses_books ? Number(fs.books || 0) : 0;
        var lunch = s.uses_lunch ? Number(fs.lunch || 0) : 0;
        var transport = s.uses_transport ? Number(fs.transport || 0) : 0;
        var gross = tuition + books + lunch + transport;
        var discPct = Number(fs.sibling_discount == null ? 10 : fs.sibling_discount);
        var discount = (Number(s.sibling_order) || 1) >= 2 ? Math.round(gross * discPct / 100) : 0;
        var net = gross - discount;
        var paid = 0;
        DB.payments.forEach(function (p) { if (p.student_id === s.id) paid += Number(p.amount) || 0; });
        var balance = net - paid;
        var status = balance <= 0 ? "Paid" : (paid > 0 ? "Partial" : "Unpaid");
        return { tuition: tuition, books: books, lunch: lunch, transport: transport, gross: gross, discount: discount, net: net, paid: paid, balance: balance, status: status };
      }
      function paymentsFor(studentId) { return DB.payments.filter(function (p) { return p.student_id === studentId; }).sort(function (a, b) { return String(a.receipt_no).localeCompare(String(b.receipt_no)); }); }
      function nextReceiptNo() {
        var max = 0, prefix = "R-2026-";
        DB.payments.forEach(function (p) {
          var m = /^(.+?)(\d+)$/.exec(String(p.receipt_no || ""));
          if (m && Number(m[2]) > max) { max = Number(m[2]); prefix = m[1]; }
        });
        return prefix + String(max + 1).padStart(4, "0");
      }
      function nextStudentCode() {
        var max = 0;
        DB.students.forEach(function (s) { var n = parseInt(s.student_code, 10); if (!isNaN(n) && n > max) max = n; });
        return String(max + 1);
      }

      /* ================= attendance / marks ================= */
      function attStats(studentId) {
        var total = 0, attended = 0;
        DB.attendance.forEach(function (a) {
          if (a.student_id !== studentId) return;
          total++;
          if (a.status === "Present" || a.status === "Late") attended++;
        });
        return { total: total, attended: attended, pct: total ? Math.round(attended * 100 / total) : null };
      }
      function marksFor(studentId) { return DB.marks.filter(function (m) { return m.student_id === studentId; }); }
      function marksAvg(studentId) {
        var ms = marksFor(studentId); if (!ms.length) return null;
        var sum = 0; ms.forEach(function (m) { sum += (Number(m.score) || 0) / (Number(m.max_score) || 100) * 100; });
        return Math.round(sum / ms.length);
      }

      /* ================= toast / sheet ================= */
      var toastTimer = null;
      function toast(msg, isErr) {
        var t = document.getElementById("toast");
        t.textContent = msg; t.className = "toast show" + (isErr ? " err" : "");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.className = "toast"; }, 3200);
      }
      function openSheet(html) {
        document.getElementById("sheetBody").innerHTML = html;
        document.getElementById("sheet").classList.add("open");
        document.getElementById("sheetBack").classList.add("open");
      }
      function closeSheet() {
        document.getElementById("sheet").classList.remove("open");
        document.getElementById("sheetBack").classList.remove("open");
      }
      document.getElementById("sheetBack").addEventListener("click", closeSheet);

      /* ================= icons (inline SVG, stroke style) ================= */
      var ICON_PATHS = {
        home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
        students: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.4c2 .6 3.3 2.1 3.8 4.6"/>',
        attendance: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="m9 16 2 2 4-4"/>',
        fees: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5h.01M18 14.5h.01"/>',
        more: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
        enroll: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        teachers: '<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7"/><path d="M2.5 13h19"/>',
        classes: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
        teacherview: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
        gradebook: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
        behaviour: '<path d="m12 3 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.9-5.4 2.9 1-6L3.3 9.4l6-.9Z"/>',
        warnings: '<path d="M10.3 4.1 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.1a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
        certificates: '<circle cx="12" cy="9" r="6"/><path d="m8.5 14-2 7 5.5-3 5.5 3-2-7"/>',
        reportcard: '<path d="M14 2.5H6A2.5 2.5 0 0 0 3.5 5v14A2.5 2.5 0 0 0 6 21.5h12A2.5 2.5 0 0 0 20.5 19V8Z"/><path d="M14 2.5v6h6.5M9 13h6M9 17h6"/>',
        settings: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.64 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09c0 .68.4 1.3 1 1.55.61.26 1.32.1 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87c.26.6.87 1 1.55 1H21a2 2 0 1 1 0 4h-.09c-.68 0-1.3.4-1.51 1Z"/>'
      };
      function icon(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:21px;height:21px">' + (ICON_PATHS[name] || "") + "</svg>"; }

      /* ================= navigation ================= */
      var NAV = [
        { id: "home", label: "Home", tab: true },
        { id: "students", label: "Students", tab: true },
        { id: "attendance", label: "Attendance", tab: true },
        { id: "fees", label: "Fees", tab: true },
        { id: "more", label: "More", tab: true },
        { id: "enroll", label: "Enrollment" },
        { id: "teachers", label: "Teachers" },
        { id: "classes", label: "Class Summary" },
        { id: "teacherview", label: "Teacher View" },
        { id: "gradebook", label: "Gradebook" },
        { id: "behaviour", label: "Behaviour" },
        { id: "warnings", label: "Early Warnings" },
        { id: "certificates", label: "Certificates" },
        { id: "reportcard", label: "Report Card" },
        { id: "settings", label: "Settings" }
      ];
      function navLabel(id) { for (var i = 0; i < NAV.length; i++) if (NAV[i].id === id) return NAV[i].label; return id; }
      function tabFor(routeName) {
        if (["home"].indexOf(routeName) >= 0) return "home";
        if (["students", "student", "enroll"].indexOf(routeName) >= 0) return "students";
        if (routeName === "attendance") return "attendance";
        if (routeName === "fees") return "fees";
        if (routeName === "more") return "more";
        return "more";
      }
      function renderNav() {
        var tab = tabFor(route.name);
        document.getElementById("tabbar").innerHTML = NAV.filter(function (n) { return n.tab; }).map(function (n) {
          return '<button data-nav="' + n.id + '" class="' + (tab === n.id ? "on" : "") + '"><span class="tic">' + icon(n.id) + '</span>' + n.label + "</button>";
        }).join("");
        var groups = [["Main", ["home", "students", "attendance", "fees"]], ["School", ["enroll", "teachers", "classes", "teacherview"]], ["Records", ["gradebook", "behaviour", "warnings", "certificates", "reportcard", "settings"]]];
        document.getElementById("sidebar").innerHTML = groups.map(function (g) {
          return '<div class="side-label">' + g[0] + "</div>" + g[1].map(function (id) {
            var n = NAV.filter(function (x) { return x.id === id; })[0];
            return '<button data-nav="' + id + '" class="' + (tab === id || route.name === id ? "on" : "") + '"><span class="tic">' + icon(n.id) + "</span>" + n.label + "</button>";
          }).join("");
        }).join("");
        Array.prototype.forEach.call(document.querySelectorAll("[data-nav]"), function (b) {
          b.addEventListener("click", function () { go(b.getAttribute("data-nav")); });
        });
      }
      function go(name, param) {
        route = { name: name, param: param || null };
        closeSheet();
        renderNav();
        render();
        window.scrollTo(0, 0);
      }
      function render() {
        var v = document.getElementById("view");
        var fn = VIEWS[route.name] || VIEWS.home;
        v.innerHTML = fn();
        var bind = BINDS[route.name];
        if (bind) bind();
      }

      /* ================= shared fragments ================= */
      function pillForFeeStatus(st) { return st === "Paid" ? '<span class="pill green">Paid</span>' : st === "Partial" ? '<span class="pill amber">Partial</span>' : '<span class="pill red">Unpaid</span>'; }
      function attPill(pct) {
        if (pct === null) return '<span class="pill grey">No record</span>';
        if (pct < 85) return '<span class="pill red">' + pct + "% · at risk</span>";
        if (pct < 92) return '<span class="pill amber">' + pct + "%</span>";
        return '<span class="pill green">' + pct + "%</span>";
      }
      function classOptions(selected, includeAll) {
        var h = includeAll ? '<option value="All"' + (selected === "All" ? " selected" : "") + ">All classes</option>" : "";
        sortedClasses().forEach(function (c) { h += '<option value="' + esc(c.name) + '"' + (selected === c.name ? " selected" : "") + ">" + esc(c.name) + "</option>"; });
        return h;
      }
      function studentOptions(selected) {
        return visibleStudents().filter(function (s) { return s.status === "Active"; })
          .sort(function (a, b) { return fullName(a).localeCompare(fullName(b)); })
          .map(function (s) { return '<option value="' + s.id + '"' + (selected === s.id ? " selected" : "") + ">" + esc(fullName(s)) + " · " + esc(s.class_name) + "</option>"; }).join("");
      }
      function statusPill(st) {
        var map = { Active: "green", Left: "red", Transferred: "amber", Promoted: "blue", Graduated: "gold" };
        return '<span class="pill ' + (map[st] || "grey") + '">' + esc(st) + "</span>";
      }

      /* ================= VIEWS ================= */
      var VIEWS = {}, BINDS = {};

      /* ---------- Home / Principal Dashboard ---------- */
      VIEWS.home = function () {
        var st = DB.settings || {};
        var students = visibleStudents();
        var active = students.filter(function (s) { return s.status === "Active"; });
        var collected = 0, payable = 0;
        students.forEach(function (s) { var f = feeFor(s); collected += f.paid; payable += f.net; });
        DB.payments.forEach(function (p) { /* payments for non-visible students excluded above */ });
        var outstanding = payable - collected;
        var recent = DB.payments.slice().sort(function (a, b) { return String(b.paid_on || "").localeCompare(String(a.paid_on || "")) || String(b.receipt_no).localeCompare(String(a.receipt_no)); }).slice(0, 6);
        var balances = active.map(function (s) { return { s: s, f: feeFor(s) }; }).filter(function (x) { return x.f.balance > 0; }).sort(function (a, b) { return b.f.balance - a.f.balance; }).slice(0, 5);
        var atRisk = active.map(function (s) { return { s: s, a: attStats(s.id) }; }).filter(function (x) { return x.a.pct !== null && x.a.pct < 85; }).sort(function (a, b) { return a.a.pct - b.a.pct; }).slice(0, 5);
        var perClass = sortedClasses().map(function (c) {
          var n = active.filter(function (s) { return s.class_name === c.name; }).length;
          return { c: c, n: n };
        });
        var maxN = Math.max.apply(null, perClass.map(function (x) { return x.n; }).concat([1]));

        var h = "";
        h += '<section class="hero"><h1>' + esc(st.school_name || "My School") + "</h1>" +
          "<p>" + esc(st.school_year || "") + " · " + esc(st.current_term || "") + (isTeacherMode() ? " · Teacher mode" + (teacherOwnClass ? " · " + esc(teacherOwnClass) : "") : " · Principal Dashboard") + "</p>" +
          '<div class="hero-stats">' +
          '<div class="hero-stat"><b>' + active.length + "</b><span>Students</span></div>" +
          '<div class="hero-stat"><b>' + DB.teachers.filter(function (t) { return t.status === "Active"; }).length + "</b><span>Teachers</span></div>" +
          '<div class="hero-stat"><b>' + DB.classes.length + "</b><span>Classes</span></div>" +
          "</div></section>";

        h += '<div class="stat-cards" style="margin-top:14px">' +
          '<div class="glass stat-card"><div class="k">Fees collected</div><div class="v">' + fmtRs(collected) + '</div><div class="s">of ' + fmtRs(payable) + " payable</div></div>" +
          '<div class="glass stat-card"><div class="k">Outstanding</div><div class="v">' + fmtRs(outstanding) + '</div><div class="s">' + active.filter(function (s) { return feeFor(s).balance > 0; }).length + " students with dues</div></div>" +
          '<div class="glass stat-card"><div class="k">Receipts</div><div class="v">' + DB.payments.length + '</div><div class="s">payments recorded</div></div>' +
          '<div class="glass stat-card"><div class="k">At-risk attendance</div><div class="v">' + atRisk.length + '</div><div class="s">below 85% attendance</div></div>' +
          "</div>";

        h += '<div class="grid2" style="margin-top:14px"><section class="glass card-pad"><h3 style="margin:0 0 8px;font-size:18px">Students per class</h3>';
        perClass.forEach(function (x) {
          h += '<div class="kv"><span class="k">' + esc(x.c.name) + (x.c.room ? " · " + esc(x.c.room) : "") + '</span><span class="v">' + x.n + '</span></div><div class="bar"><i style="width:' + Math.round(x.n * 100 / maxN) + '%"></i></div>';
        });
        h += "</section>";

        h += '<section class="glass card-pad"><h3 style="margin:0 0 8px;font-size:18px">Recent receipts</h3>';
        if (!recent.length) h += '<p class="meta">No payments recorded yet.</p>';
        recent.forEach(function (p) {
          var s = studentById(p.student_id);
          h += '<div class="kv"><span class="k">' + esc(p.receipt_no) + " · " + esc(s ? fullName(s) : "—") + '</span><span class="v">' + fmtRs(p.amount) + '</span></div><div class="meta" style="margin:-4px 0 4px">' + fmtDate(p.paid_on) + " · " + esc(p.method || "Cash") + "</div>";
        });
        h += "</section></div>";

        h += '<div class="grid2"><section class="glass card-pad"><h3 style="margin:0 0 8px;font-size:18px">Largest balances</h3>';
        if (!balances.length) h += '<p class="meta">All fees are settled.</p>';
        balances.forEach(function (x) {
          h += '<button class="row-item" data-student="' + x.s.id + '">' + avatarHtml(fullName(x.s), 38) + '<span class="grow"><span class="nm">' + esc(fullName(x.s)) + '</span><br><span class="meta">' + esc(x.s.class_name) + " · " + esc(x.f.status) + '</span></span><b class="num">' + fmtRs(x.f.balance) + "</b></button>";
        });
        h += '</section><section class="glass card-pad"><h3 style="margin:0 0 8px;font-size:18px">At-risk students · attendance &lt; 85%</h3>';
        if (!atRisk.length) h += '<p class="meta">No attendance records yet, or nobody is below 85%.</p>';
        atRisk.forEach(function (x) {
          h += '<button class="row-item" data-student="' + x.s.id + '">' + avatarHtml(fullName(x.s), 38) + '<span class="grow"><span class="nm">' + esc(fullName(x.s)) + '</span><br><span class="meta">' + esc(x.s.class_name) + " · " + x.a.attended + "/" + x.a.total + ' days</span></span>' + attPill(x.a.pct) + "</button>";
        });
        h += "</section></div>";
        return h;
      };
      BINDS.home = function () { bindStudentRows(); };
      function bindStudentRows() {
        Array.prototype.forEach.call(document.querySelectorAll("[data-student]"), function (b) {
          b.addEventListener("click", function () { go("student", b.getAttribute("data-student")); });
        });
      }

      /* ---------- Students ---------- */
      VIEWS.students = function () {
        var list = visibleStudents();
        var q = ui.studentQuery.toLowerCase();
        list = list.filter(function (s) {
          if (ui.studentClass !== "All" && s.class_name !== ui.studentClass) return false;
          if (ui.studentStatus !== "All" && s.status !== ui.studentStatus) return false;
          if (q) {
            var hay = (fullName(s) + " " + (s.student_code || "") + " " + (s.guardian || "") + " " + (s.class_name || "")).toLowerCase();
            if (hay.indexOf(q) < 0) return false;
          }
          return true;
        });
        list.sort(function (a, b) { return (parseInt(a.student_code, 10) || 0) - (parseInt(b.student_code, 10) || 0); });
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Students</h2><span class="sub">' + list.length + " shown</span></div>";
        h += '<div class="searchbar"><input type="text" class="search-input" id="stuQ" placeholder="Search name, code, guardian, class…" value="' + esc(ui.studentQuery) + '">' +
          '<select id="stuClass" style="flex:0 1 170px">' + classOptions(ui.studentClass, true) + "</select>" +
          '<select id="stuStatus" style="flex:0 1 150px">' + ["Active", "Left", "Transferred", "Promoted", "Graduated", "All"].map(function (x) { return '<option value="' + x + '"' + (ui.studentStatus === x ? " selected" : "") + ">" + (x === "All" ? "All statuses" : x) + "</option>"; }).join("") + "</select>" +
          '<button class="btn btn-gold" id="addStudentBtn">＋ Enroll student</button></div>';
        h += '<section class="glass" style="padding:6px">';
        if (!list.length) h += '<div class="empty">No students match. Try a different search.</div>';
        list.forEach(function (s) {
          var f = feeFor(s);
          h += '<button class="row-item" data-student="' + s.id + '">' + avatarHtml(fullName(s)) +
            '<span class="grow"><span class="nm">' + esc(fullName(s)) + '</span><br><span class="meta">#' + esc(s.student_code) + " · " + esc(s.class_name) + " " + esc(s.section || "A") + " · " + esc(s.guardian || "—") + "</span></span>" +
            (s.status !== "Active" ? statusPill(s.status) : pillForFeeStatus(f.status)) + '<span class="chev">›</span></button>';
        });
        h += "</section>";
        return h;
      };
      BINDS.students = function () {
        bindStudentRows();
        document.getElementById("stuQ").addEventListener("input", function (e) { ui.studentQuery = e.target.value; refreshListOnly(); });
        document.getElementById("stuClass").addEventListener("change", function (e) { ui.studentClass = e.target.value; render(); var q = document.getElementById("stuQ"); if (q) q.focus(); });
        document.getElementById("stuStatus").addEventListener("change", function (e) { ui.studentStatus = e.target.value; render(); });
        document.getElementById("addStudentBtn").addEventListener("click", function () { go("enroll"); });
        function refreshListOnly() { var pos = document.getElementById("stuQ").selectionStart; render(); var q = document.getElementById("stuQ"); q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) {} }
      };

      /* ---------- Student detail ---------- */
      VIEWS.student = function () {
        var s = studentById(route.param);
        if (!s) return '<div class="empty">Student not found.</div>';
        var f = feeFor(s);
        var a = attStats(s.id);
        var pays = paymentsFor(s.id);
        var marks = marksFor(s.id);
        var beh = DB.behaviour.filter(function (b) { return b.student_id === s.id; }).sort(function (x, y) { return String(y.date).localeCompare(String(x.date)); });
        var h = '<button class="btn btn-ghost btn-sm no-print" id="backBtn" style="margin-bottom:12px">‹ All students</button>';
        h += '<section class="glass card-pad"><div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">' + avatarHtml(fullName(s), 60) +
          '<div class="grow"><h2 class="serif" style="margin:0;font-size:25px">' + esc(fullName(s)) + '</h2><div class="meta">Student #' + esc(s.student_code) + " · " + esc(s.class_name) + " " + esc(s.section || "A") + " · " + esc(classTeacherName(s.class_name)) + '</div></div>' + statusPill(s.status) + "</div>" +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px" class="no-print">' +
          '<button class="btn btn-gold btn-sm" id="editBtn">Edit record</button>' +
          '<button class="btn btn-ghost btn-sm" id="payBtn">Record payment</button>' +
          '<button class="btn btn-ghost btn-sm" id="rcBtn">Report card</button>' +
          '<button class="btn btn-ghost btn-sm" id="certBtn">Certificates</button></div></section>';

        h += '<div class="grid2" style="margin-top:14px"><section class="glass card-pad"><h3 style="margin:0 0 6px;font-size:18px">Profile</h3>' +
          kv("Gender", s.gender) + kv("Date of birth", fmtDate(s.dob)) + kv("Admission date", fmtDate(s.admission_date)) +
          kv("Guardian", s.guardian) + kv("Guardian phone", s.guardian_phone) + kv("Guardian email", s.guardian_email) +
          kv("Family ID", s.family_id || "—") + kv("Sibling order", s.sibling_order || 1) +
          kv("Services", [s.uses_books ? "Books" : null, s.uses_lunch ? "Lunch" : null, s.uses_transport ? "Transport" : null].filter(Boolean).join(", ") || "Tuition only") +
          (s.status !== "Active" ? kv("Leaving date", fmtDate(s.leaving_date)) + kv("Leaving reason", s.leaving_reason || "—") : "") +
          "</section>";

        h += '<section class="glass card-pad"><h3 style="margin:0 0 6px;font-size:18px">Fees · ' + esc(DB.settings.current_term || "Term 1") + '</h3>' +
          kv("Tuition (" + esc(s.class_name) + ")", fmtRs(f.tuition)) +
          (f.books ? kv("Books", fmtRs(f.books)) : "") + (f.lunch ? kv("Lunch", fmtRs(f.lunch)) : "") + (f.transport ? kv("Transport", fmtRs(f.transport)) : "") +
          kv("Gross", fmtRs(f.gross)) + (f.discount ? kv("Sibling discount", "− " + fmtRs(f.discount)) : "") +
          kv("Net payable", fmtRs(f.net)) + kv("Paid", fmtRs(f.paid)) +
          '<div class="kv"><span class="k">Balance</span><span class="v">' + fmtRs(f.balance) + " " + pillForFeeStatus(f.status) + "</span></div>" +
          '<div class="meta" style="margin-top:6px">Instalments: 3 × ' + fmtRs(f.net / 3) + "</div></section></div>";

        h += '<div class="grid2"><section class="glass card-pad"><h3 style="margin:0 0 6px;font-size:18px">Attendance</h3>' +
          (a.total ? kv("Days marked", a.total) + kv("Attended (Present + Late)", a.attended) + '<div style="margin-top:8px">' + attPill(a.pct) + "</div>" : '<p class="meta">No attendance marked yet.</p>') +
          '</section><section class="glass card-pad"><h3 style="margin:0 0 6px;font-size:18px">Payments</h3>';
        if (!pays.length) h += '<p class="meta">No payments recorded.</p>';
        pays.forEach(function (p) { h += kv(p.receipt_no + " · " + fmtDate(p.paid_on), fmtRs(p.amount) + ' <span class="meta">(' + esc(p.method || "Cash") + ")</span>"); });
        h += "</section></div>";

        h += '<div class="grid2"><section class="glass card-pad"><h3 style="margin:0 0 6px;font-size:18px">Marks</h3>';
        if (!marks.length) h += '<p class="meta">No marks recorded yet.</p>';
        marks.forEach(function (m) { h += kv(esc(m.subject) + ' <span class="meta">(' + esc(m.term || "") + ")</span>", (Number(m.score) || 0) + " / " + (Number(m.max_score) || 100)); });
        var avg = marksAvg(s.id);
        if (avg !== null) h += kv("Average", avg + "%");
        h += '</section><section class="glass card-pad"><h3 style="margin:0 0 6px;font-size:18px">Behaviour</h3>';
        if (!beh.length) h += '<p class="meta">No behaviour notes.</p>';
        beh.slice(0, 6).forEach(function (b) { h += '<div class="kv"><span class="k">' + fmtDate(b.date) + " · " + esc(b.kind) + '</span><span class="v" style="text-align:right;max-width:60%">' + esc(b.note) + "</span></div>"; });
        h += "</section></div>";
        return h;
        function kv(k, v) { return '<div class="kv"><span class="k">' + k + '</span><span class="v">' + (v == null || v === "" ? "—" : v) + "</span></div>"; }
      };
      BINDS.student = function () {
        var s = studentById(route.param); if (!s) return;
        document.getElementById("backBtn").addEventListener("click", function () { go("students"); });
        document.getElementById("editBtn").addEventListener("click", function () { openStudentForm(s); });
        document.getElementById("payBtn").addEventListener("click", function () { openPaymentForm(s); });
        document.getElementById("rcBtn").addEventListener("click", function () { ui.reportStudent = s.id; go("reportcard"); });
        document.getElementById("certBtn").addEventListener("click", function () { ui.certStudent = s.id; go("certificates"); });
      };

      /* ---------- Student form (add / edit) ---------- */
      function studentFormHtml(s) {
        var isNew = !s; s = s || { section: "A", gender: "Male", status: "Active", sibling_order: 1, uses_books: true, uses_lunch: false, uses_transport: false, admission_date: todayStr(), class_name: (isTeacherMode() && teacherOwnClass) || "Grade 1" };
        var statuses = ["Active", "Left", "Transferred", "Promoted", "Graduated"];
        return "<h3>" + (isNew ? "Enroll new student" : "Edit student") + '</h3><div class="sub">' + (isNew ? "Student code will be <b>" + nextStudentCode() + "</b>. The record is saved straight to the shared database." : "Student #" + esc(s.student_code)) + "</div>" +
          '<form id="stuForm"><div class="form2">' +
          field("First name", '<input type="text" name="first_name" required value="' + esc(s.first_name || "") + '">') +
          field("Last name", '<input type="text" name="last_name" value="' + esc(s.last_name || "") + '">') +
          field("Class", '<select name="class_name">' + classOptions(s.class_name, false) + "</select>") +
          field("Section", '<input type="text" name="section" value="' + esc(s.section || "A") + '">') +
          field("Gender", '<select name="gender">' + ["Male", "Female"].map(function (g) { return '<option' + (s.gender === g ? " selected" : "") + ">" + g + "</option>"; }).join("") + "</select>") +
          field("Date of birth", '<input type="date" name="dob" value="' + esc(s.dob || "") + '">') +
          field("Guardian name", '<input type="text" name="guardian" value="' + esc(s.guardian || "") + '">') +
          field("Guardian phone", '<input type="tel" name="guardian_phone" value="' + esc(s.guardian_phone || "") + '">') +
          field("Guardian email", '<input type="email" name="guardian_email" value="' + esc(s.guardian_email || "") + '">') +
          field("Family ID (links siblings)", '<input type="text" name="family_id" value="' + esc(s.family_id || "") + '">') +
          field("Sibling order", '<input type="number" name="sibling_order" min="1" value="' + (s.sibling_order || 1) + '">') +
          field("Admission date", '<input type="date" name="admission_date" value="' + esc(s.admission_date || "") + '">') +
          field("Status", '<select name="status" id="stuStatusSel">' + statuses.map(function (x) { return '<option' + (s.status === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select>") +
          "</div>" +
          '<div id="leavingFields" style="display:' + (s.status !== "Active" ? "block" : "none") + '"><div class="form2">' +
          field("Leaving date", '<input type="date" name="leaving_date" value="' + esc(s.leaving_date || "") + '">') +
          field("Leaving reason", '<input type="text" name="leaving_reason" value="' + esc(s.leaving_reason || "") + '">') +
          "</div></div>" +
          '<div class="checks" style="margin:4px 0 16px">' +
          '<label class="check"><input type="checkbox" name="uses_books"' + (s.uses_books ? " checked" : "") + "> Books</label>" +
          '<label class="check"><input type="checkbox" name="uses_lunch"' + (s.uses_lunch ? " checked" : "") + "> Lunch</label>" +
          '<label class="check"><input type="checkbox" name="uses_transport"' + (s.uses_transport ? " checked" : "") + "> Transport</label></div>" +
          '<button class="btn btn-gold btn-block" type="submit" id="stuSaveBtn">' + (isNew ? "Enroll student" : "Save changes") + "</button>" +
          '<button class="btn btn-ghost btn-block" type="button" id="stuCancelBtn" style="margin-top:8px">Cancel</button></form>';
        function field(l, inner) { return '<div class="field"><label>' + l + "</label>" + inner + "</div>"; }
      }
      function openStudentForm(s) {
        openSheet(studentFormHtml(s));
        wireStudentForm(s);
      }
      function wireStudentForm(existing) {
        document.getElementById("stuCancelBtn").addEventListener("click", closeSheet);
        var sel = document.getElementById("stuStatusSel");
        sel.addEventListener("change", function () { document.getElementById("leavingFields").style.display = sel.value !== "Active" ? "block" : "none"; });
        document.getElementById("stuForm").addEventListener("submit", function (e) {
          e.preventDefault();
          var fd = new FormData(e.target);
          var btn = document.getElementById("stuSaveBtn"); btn.disabled = true; btn.textContent = "Saving…";
          var body = {
            first_name: String(fd.get("first_name") || "").trim(),
            last_name: String(fd.get("last_name") || "").trim(),
            class_name: fd.get("class_name"), section: String(fd.get("section") || "A").trim() || "A",
            gender: fd.get("gender"), dob: fd.get("dob") || null,
            guardian: String(fd.get("guardian") || "").trim() || null,
            guardian_phone: String(fd.get("guardian_phone") || "").trim() || null,
            guardian_email: String(fd.get("guardian_email") || "").trim() || null,
            family_id: String(fd.get("family_id") || "").trim() || null,
            sibling_order: Number(fd.get("sibling_order")) || 1,
            admission_date: fd.get("admission_date") || null,
            status: fd.get("status"),
            uses_books: !!fd.get("uses_books"), uses_lunch: !!fd.get("uses_lunch"), uses_transport: !!fd.get("uses_transport")
          };
          if (body.status !== "Active") { body.leaving_date = fd.get("leaving_date") || null; body.leaving_reason = String(fd.get("leaving_reason") || "").trim() || null; }
          else { body.leaving_date = null; body.leaving_reason = null; }
          var req = existing
            ? api("students?id=eq." + existing.id, { method: "PATCH", body: body, prefer: "return=representation" })
            : api("students", { method: "POST", body: Object.assign({ student_code: nextStudentCode() }, body), prefer: "return=representation" });
          req.then(function (rows) {
            return reload("students").then(function () {
              closeSheet();
              toast(existing ? "Student updated." : "Student enrolled with code " + body.student_code + ".");
              if (existing) go("student", existing.id);
              else if (rows && rows[0]) go("student", rows[0].id);
              else go("students");
            });
          }).catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
        });
      }

      /* ---------- Enrollment screen ---------- */
      VIEWS.enroll = function () {
        return '<div class="sec-head" style="margin-top:4px"><h2>Enrollment Form</h2><span class="sub">Next student code: ' + nextStudentCode() + '</span></div><section class="glass card-pad" id="enrollCard"></section>';
      };
      BINDS.enroll = function () {
        document.getElementById("enrollCard").innerHTML = studentFormHtml(null);
        wireStudentForm(null);
        var cancel = document.getElementById("stuCancelBtn"); if (cancel) cancel.style.display = "none";
      };

      /* ---------- Payment form ---------- */
      function openPaymentForm(s) {
        var f = feeFor(s);
        var nextInst = Math.min(paymentsFor(s.id).length + 1, 3);
        openSheet("<h3>Record payment</h3><div class=\"sub\">" + esc(fullName(s)) + " · " + esc(s.class_name) + " · balance " + fmtRs(f.balance) + " · receipt <b>" + nextReceiptNo() + "</b></div>" +
          '<form id="payForm"><div class="form2">' +
          '<div class="field"><label>Amount (Rs)</label><input type="number" name="amount" min="1" step="1" required value="' + (f.balance > 0 ? Math.ceil(f.net / 3) : "") + '"></div>' +
          '<div class="field"><label>Instalment</label><select name="instalment">' + [1, 2, 3].map(function (i) { return '<option value="' + i + '"' + (i === nextInst ? " selected" : "") + ">Instalment " + i + "</option>"; }).join("") + "</select></div>" +
          '<div class="field"><label>Method</label><select name="method">' + ["Cash", "Bank transfer", "Mobile money", "Card", "Cheque"].map(function (m) { return "<option>" + m + "</option>"; }).join("") + "</select></div>" +
          '<div class="field"><label>Date</label><input type="date" name="paid_on" value="' + todayStr() + '"></div></div>' +
          '<div class="field"><label>Note (optional)</label><input type="text" name="note" placeholder="Reference / remarks"></div>' +
          '<button class="btn btn-gold btn-block" type="submit" id="paySaveBtn">Save payment</button>' +
          '<button class="btn btn-ghost btn-block" type="button" id="payCancelBtn" style="margin-top:8px">Cancel</button></form>');
        document.getElementById("payCancelBtn").addEventListener("click", closeSheet);
        document.getElementById("payForm").addEventListener("submit", function (e) {
          e.preventDefault();
          var fd = new FormData(e.target);
          var btn = document.getElementById("paySaveBtn"); btn.disabled = true; btn.textContent = "Saving…";
          var body = { receipt_no: nextReceiptNo(), student_id: s.id, amount: Number(fd.get("amount")) || 0, instalment: Number(fd.get("instalment")) || 1, method: fd.get("method"), note: String(fd.get("note") || "").trim() || null, paid_on: fd.get("paid_on") || todayStr() };
          api("payments", { method: "POST", body: body, prefer: "return=representation" }).then(function () {
            return reload("payments");
          }).then(function () {
            closeSheet(); toast("Payment saved · " + body.receipt_no + " · " + fmtRs(body.amount)); render();
          }).catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
        });
      }

      /* ---------- Teachers ---------- */
      VIEWS.teachers = function () {
        var list = DB.teachers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Teachers</h2><span class="sub">' + list.length + " on staff</span></div>";
        if (!isTeacherMode()) h += '<div style="margin-bottom:14px"><button class="btn btn-gold" id="addTeacherBtn">＋ Add teacher</button></div>';
        h += '<section class="glass" style="padding:6px">';
        if (!list.length) h += '<div class="empty">No teachers in the database yet.</div>';
        list.forEach(function (t) {
          var myClasses = DB.classes.filter(function (c) { return c.teacher_id === t.id; }).map(function (c) { return c.name; });
          h += '<button class="row-item" data-teacher="' + t.id + '">' + avatarHtml(t.name) +
            '<span class="grow"><span class="nm">' + esc(t.name) + '</span><br><span class="meta">' + esc(myClasses.length ? "Class teacher · " + myClasses.join(", ") : (t.subject || "Teacher")) + (t.subject && myClasses.length ? " · " + esc(t.subject) : "") + "</span></span>" +
            (isTeacherMode() ? "" : '<span style="text-align:right"><b class="num">' + fmtRs(t.salary) + '</b><br><span class="meta">per month</span></span>') +
            (t.status !== "Active" ? statusPill(t.status) : "") + '<span class="chev">›</span></button>';
        });
        h += "</section>";
        if (isTeacherMode()) h += '<p class="meta" style="margin-top:10px">Salaries are visible in Principal mode only.</p>';
        return h;
      };
      BINDS.teachers = function () {
        Array.prototype.forEach.call(document.querySelectorAll("[data-teacher]"), function (b) {
          b.addEventListener("click", function () { openTeacherSheet(teacherById(b.getAttribute("data-teacher"))); });
        });
        var add = document.getElementById("addTeacherBtn");
        if (add) add.addEventListener("click", function () { openTeacherSheet(null); });
      };
      function openTeacherSheet(t) {
        var isNew = !t;
        t = t || { status: "Active", time_in: "08:00", time_out: "14:00", experience_years: 0 };
        var myClassIds = DB.classes.filter(function (c) { return c.teacher_id === (t.id || ""); }).map(function (c) { return c.id; });
        var canEdit = !isTeacherMode();
        openSheet("<h3>" + (isNew ? "Add teacher" : esc(t.name)) + '</h3><div class="sub">' + (isNew ? "Saved to the shared database." : esc(t.subject || "Teacher")) + "</div>" +
          (isNew || canEdit ? '<form id="tchForm"><div class="form2">' +
            fld("Full name", '<input type="text" name="name" required value="' + esc(t.name || "") + '">') +
            fld("Subject / role", '<input type="text" name="subject" value="' + esc(t.subject || "") + '">') +
            fld("Phone", '<input type="tel" name="phone" value="' + esc(t.phone || "") + '">') +
            fld("Email", '<input type="email" name="email" value="' + esc(t.email || "") + '">') +
            fld("Joining date", '<input type="date" name="joining_date" value="' + esc(t.joining_date || "") + '">') +
            fld("Monthly salary (Rs)", '<input type="number" name="salary" min="0" value="' + (t.salary == null ? "" : t.salary) + '">') +
            fld("Time in", '<input type="time" name="time_in" value="' + esc(t.time_in || "08:00") + '">') +
            fld("Time out", '<input type="time" name="time_out" value="' + esc(t.time_out || "14:00") + '">') +
            fld("Qualification", '<input type="text" name="qualification" value="' + esc(t.qualification || "") + '">') +
            fld("Experience (years)", '<input type="number" name="experience_years" min="0" value="' + (t.experience_years || 0) + '">') +
            fld("Status", '<select name="status">' + ["Active", "On leave", "Left"].map(function (x) { return '<option' + (t.status === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select>") +
            fld("Designated class", '<select name="class_id"><option value="">— None —</option>' + sortedClasses().map(function (c) { return '<option value="' + c.id + '"' + (myClassIds.indexOf(c.id) >= 0 ? " selected" : "") + ">" + esc(c.name) + (c.room ? " · " + esc(c.room) : "") + "</option>"; }).join("") + "</select>") +
            '</div><button class="btn btn-gold btn-block" type="submit" id="tchSaveBtn">' + (isNew ? "Add teacher" : "Save changes") + '</button></form>' : teacherDetailHtml(t)) +
          '<button class="btn btn-ghost btn-block" type="button" id="tchCloseBtn" style="margin-top:8px">Close</button>');
        document.getElementById("tchCloseBtn").addEventListener("click", closeSheet);
        var form = document.getElementById("tchForm");
        if (form) form.addEventListener("submit", function (e) {
          e.preventDefault();
          var fd = new FormData(e.target);
          var btn = document.getElementById("tchSaveBtn"); btn.disabled = true; btn.textContent = "Saving…";
          var body = {
            name: String(fd.get("name") || "").trim(), subject: String(fd.get("subject") || "").trim() || null,
            phone: String(fd.get("phone") || "").trim() || null, email: String(fd.get("email") || "").trim() || null,
            joining_date: fd.get("joining_date") || null, salary: fd.get("salary") === "" ? null : Number(fd.get("salary")),
            time_in: fd.get("time_in") || "08:00", time_out: fd.get("time_out") || "14:00",
            qualification: String(fd.get("qualification") || "").trim() || null,
            experience_years: Number(fd.get("experience_years")) || 0, status: fd.get("status")
          };
          var classId = fd.get("class_id");
          var req = isNew
            ? api("teachers", { method: "POST", body: body, prefer: "return=representation" })
            : api("teachers?id=eq." + t.id, { method: "PATCH", body: body, prefer: "return=representation" });
          req.then(function (rows) {
            var tid = isNew ? (rows && rows[0] && rows[0].id) : t.id;
            var chain = Promise.resolve();
            // clear this teacher from other classes, then set chosen class
            DB.classes.forEach(function (c) {
              if (c.teacher_id === tid && c.id !== classId) chain = chain.then(function () { return api("classes?id=eq." + c.id, { method: "PATCH", body: { teacher_id: null } }); });
            });
            if (classId) chain = chain.then(function () { return api("classes?id=eq." + classId, { method: "PATCH", body: { teacher_id: tid } }); });
            return chain;
          }).then(function () { return Promise.all([reload("teachers"), reload("classes")]); })
            .then(function () { closeSheet(); toast(isNew ? "Teacher added." : "Teacher updated."); render(); })
            .catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
        });
        function fld(l, inner) { return '<div class="field"><label>' + l + "</label>" + inner + "</div>"; }
      }
      function teacherDetailHtml(t) {
        var myClasses = DB.classes.filter(function (c) { return c.teacher_id === t.id; }).map(function (c) { return c.name + (c.room ? " (" + c.room + ")" : ""); });
        function kv(k, v) { return '<div class="kv"><span class="k">' + k + '</span><span class="v">' + esc(v == null || v === "" ? "—" : v) + "</span></div>"; }
        return kv("Designated class", myClasses.join(", ") || "—") + kv("Subject", t.subject) + kv("Phone", t.phone) + kv("Email", t.email) +
          kv("Joining date", fmtDate(t.joining_date)) + kv("Timings", (t.time_in || "08:00") + " – " + (t.time_out || "14:00")) +
          kv("Qualification", t.qualification) + kv("Experience", (t.experience_years || 0) + " years") + kv("Status", t.status);
      }

      /* ---------- Class Summary ---------- */
      VIEWS.classes = function () {
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Class Summary</h2><span class="sub">' + esc(DB.settings.current_term || "") + " · " + esc(DB.settings.school_year || "") + "</span></div>";
        h += '<section class="glass card-pad"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Class</th><th>Teacher</th><th>Room</th><th class="right">Students</th><th class="right">Boys/Girls</th><th class="right">Avg att.</th><th class="right">Avg marks</th><th class="right">Payable</th><th class="right">Collected</th><th class="right">Outstanding</th></tr></thead><tbody>';
        sortedClasses().forEach(function (c) {
          var studs = DB.students.filter(function (s) { return s.class_name === c.name; });
          var active = studs.filter(function (s) { return s.status === "Active"; });
          var left = studs.length - active.length;
          var boys = active.filter(function (s) { return s.gender === "Male"; }).length;
          var girls = active.filter(function (s) { return s.gender === "Female"; }).length;
          var attPcts = active.map(function (s) { return attStats(s.id).pct; }).filter(function (x) { return x !== null; });
          var avgAtt = attPcts.length ? Math.round(attPcts.reduce(function (a, b) { return a + b; }, 0) / attPcts.length) + "%" : "—";
          var mk = active.map(function (s) { return marksAvg(s.id); }).filter(function (x) { return x !== null; });
          var avgMk = mk.length ? Math.round(mk.reduce(function (a, b) { return a + b; }, 0) / mk.length) + "%" : "—";
          var pay = 0, col = 0;
          studs.forEach(function (s) { var f = feeFor(s); pay += f.net; col += f.paid; });
          h += "<tr><td><b>" + esc(c.name) + '</b></td><td>' + esc(classTeacherName(c.name)) + "</td><td>" + esc(c.room || "—") + '</td><td class="right num">' + active.length + (left ? ' <span class="meta">(+' + left + " left)</span>" : "") + '</td><td class="right num">' + boys + " / " + girls + '</td><td class="right num">' + avgAtt + '</td><td class="right num">' + avgMk + '</td><td class="right num">' + fmtRs(pay) + '</td><td class="right num">' + fmtRs(col) + '</td><td class="right num">' + fmtRs(pay - col) + "</td></tr>";
        });
        h += "</tbody></table></div></section>";
        return h;
      };

      /* ---------- Teacher View ---------- */
      VIEWS.teacherview = function () {
        var cls = isTeacherMode() && teacherOwnClass ? teacherOwnClass : (ui.teacherClass || (sortedClasses()[2] || sortedClasses()[0] || {}).name);
        ui.teacherClass = cls;
        var roster = DB.students.filter(function (s) { return s.class_name === cls && s.status === "Active"; })
          .sort(function (a, b) { return fullName(a).localeCompare(fullName(b)); });
        var c = classByName(cls);
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Teacher View</h2><span class="sub">One class at a time</span></div>';
        h += '<div class="searchbar"><select id="tvClass" style="flex:0 1 220px" ' + (isTeacherMode() && teacherOwnClass ? "disabled" : "") + ">" + classOptions(cls, false) + "</select>" +
          '<span class="pill gold" style="align-self:center">' + esc(classTeacherName(cls)) + (c && c.room ? " · " + esc(c.room) : "") + "</span></div>";
        h += '<section class="glass" style="padding:6px">';
        if (!roster.length) h += '<div class="empty">No active students in ' + esc(cls) + " yet.</div>";
        roster.forEach(function (s) {
          var a = attStats(s.id);
          var f = feeFor(s);
          h += '<button class="row-item" data-student="' + s.id + '">' + avatarHtml(fullName(s)) +
            '<span class="grow"><span class="nm">' + esc(fullName(s)) + '</span><br><span class="meta">#' + esc(s.student_code) + " · attended " + a.attended + "/" + a.total + " days · fees " + esc(f.status) + "</span></span>" + attPill(a.pct) + '<span class="chev">›</span></button>';
        });
        h += "</section>";
        return h;
      };
      BINDS.teacherview = function () {
        bindStudentRows();
        var sel = document.getElementById("tvClass");
        if (sel) sel.addEventListener("change", function (e) { ui.teacherClass = e.target.value; render(); });
      };

      /* ---------- Attendance ---------- */
      var attDraft = {}; // studentId -> status for current class+date
      function seedAttDraft() {
        attDraft = {};
        DB.attendance.forEach(function (a) { if (a.date === ui.attDate) attDraft[a.student_id] = a.status; });
      }
      VIEWS.attendance = function () {
        var classesWithStudents = sortedClasses().filter(function (c) { return DB.students.some(function (s) { return s.class_name === c.name && s.status === "Active"; }); });
        if (!ui.attClass || !classByName(ui.attClass)) ui.attClass = (isTeacherMode() && teacherOwnClass) || (classesWithStudents[0] || {}).name || "Grade 1";
        if (isTeacherMode() && teacherOwnClass) ui.attClass = teacherOwnClass;
        var roster = DB.students.filter(function (s) { return s.class_name === ui.attClass && s.status === "Active"; })
          .sort(function (a, b) { return fullName(a).localeCompare(fullName(b)); });
        var counts = { Present: 0, Absent: 0, Late: 0, Excused: 0, unmarked: 0 };
        roster.forEach(function (s) { var v = attDraft[s.id]; if (v && counts[v] != null) counts[v]++; else counts.unmarked++; });
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Attendance</h2><span class="sub">Tap to mark · saves to the database</span></div>';
        h += '<div class="searchbar"><select id="attClassSel" style="flex:0 1 200px" ' + (isTeacherMode() && teacherOwnClass ? "disabled" : "") + ">" + classOptions(ui.attClass, false) + '</select>' +
          '<input type="date" id="attDateSel" value="' + ui.attDate + '" style="flex:0 1 190px">' +
          '<button class="btn btn-ghost btn-sm" id="allPresentBtn" style="align-self:center">Mark all present</button></div>';
        h += '<div class="chips" style="margin-bottom:12px">' +
          '<span class="pill green">Present ' + counts.Present + '</span><span class="pill red">Absent ' + counts.Absent + '</span><span class="pill amber">Late ' + counts.Late + '</span><span class="pill blue">Excused ' + counts.Excused + '</span><span class="pill grey">Unmarked ' + counts.unmarked + "</span></div>";
        h += '<section class="glass" style="padding:4px 0">';
        if (!roster.length) h += '<div class="empty">No active students in this class.</div>';
        roster.forEach(function (s) {
          var a = attStats(s.id);
          var cur = attDraft[s.id] || "";
          h += '<div class="att-row">' + avatarHtml(fullName(s), 40) + '<span class="grow"><span class="nm">' + esc(fullName(s)) + '</span><br><span class="meta">#' + esc(s.student_code) + " · overall " + (a.pct === null ? "—" : a.pct + "%") + (a.pct !== null && a.pct < 85 ? ' · <b style="color:var(--red)">at risk</b>' : "") + '</span></span><span class="att-btns">' +
            ["Present", "Absent", "Late", "Excused"].map(function (st) {
              return '<button data-att="' + s.id + "|" + st + '" class="' + (cur === st ? "on-" + st[0] : "") + '" title="' + st + '">' + st[0] + "</button>";
            }).join("") + "</span></div>";
        });
        h += '</section><button class="btn btn-gold btn-block" id="attSaveBtn" style="margin-top:14px">Save attendance · ' + esc(ui.attClass) + " · " + fmtDate(ui.attDate) + "</button>";
        return h;
      };
      BINDS.attendance = function () {
        seedAttDraft();
        document.getElementById("attClassSel").addEventListener("change", function (e) { ui.attClass = e.target.value; render(); });
        document.getElementById("attDateSel").addEventListener("change", function (e) { ui.attDate = e.target.value; render(); });
        document.getElementById("allPresentBtn").addEventListener("click", function () {
          DB.students.filter(function (s) { return s.class_name === ui.attClass && s.status === "Active"; }).forEach(function (s) { if (!attDraft[s.id]) attDraft[s.id] = "Present"; });
          render();
        });
        Array.prototype.forEach.call(document.querySelectorAll("[data-att]"), function (b) {
          b.addEventListener("click", function () {
            var parts = b.getAttribute("data-att").split("|");
            attDraft[parts[0]] = attDraft[parts[0]] === parts[1] ? "" : parts[1];
            render();
          });
        });
        document.getElementById("attSaveBtn").addEventListener("click", function () {
          var btn = this; btn.disabled = true; btn.textContent = "Saving…";
          var roster = DB.students.filter(function (s) { return s.class_name === ui.attClass && s.status === "Active"; });
          var ids = roster.map(function (s) { return s.id; });
          var rows = roster.filter(function (s) { return attDraft[s.id]; }).map(function (s) { return { student_id: s.id, date: ui.attDate, status: attDraft[s.id] }; });
          var del = ids.length ? api("attendance?date=eq." + ui.attDate + "&student_id=in.(" + ids.join(",") + ")", { method: "DELETE" }) : Promise.resolve();
          del.then(function () {
            return rows.length ? api("attendance", { method: "POST", body: rows }) : null;
          }).then(function () { return reload("attendance"); })
            .then(function () { toast("Attendance saved for " + rows.length + " students."); render(); })
            .catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
        });
      };

      /* ---------- Fees ---------- */
      VIEWS.fees = function () {
        var list = visibleStudents().filter(function (s) { return s.status === "Active"; });
        var q = ui.feeQuery.toLowerCase();
        list = list.filter(function (s) {
          if (ui.feeClass !== "All" && s.class_name !== ui.feeClass) return false;
          if (q && (fullName(s) + " " + (s.guardian || "") + " " + (s.student_code || "")).toLowerCase().indexOf(q) < 0) return false;
          return true;
        });
        var dues = list.map(function (s) { return { s: s, f: feeFor(s) }; }).sort(function (a, b) { return b.f.balance - a.f.balance; });
        var totNet = 0, totPaid = 0;
        dues.forEach(function (x) { totNet += x.f.net; totPaid += x.f.paid; });
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Fees</h2><span class="sub">' + esc(DB.settings.current_term || "") + " · per-term fees</span></div>";
        h += '<div class="stat-cards" style="margin-bottom:14px">' +
          '<div class="glass stat-card"><div class="k">Payable</div><div class="v">' + fmtRs(totNet) + '</div></div>' +
          '<div class="glass stat-card"><div class="k">Collected</div><div class="v">' + fmtRs(totPaid) + '</div></div>' +
          '<div class="glass stat-card"><div class="k">Outstanding</div><div class="v">' + fmtRs(totNet - totPaid) + '</div></div>' +
          '<div class="glass stat-card"><div class="k">Defaulters</div><div class="v">' + dues.filter(function (x) { return x.f.balance > 0; }).length + '</div><div class="s">with a balance due</div></div></div>';
        h += '<div class="searchbar"><input type="text" class="search-input" id="feeQ" placeholder="Search student or guardian…" value="' + esc(ui.feeQuery) + '">' +
          '<select id="feeClass" style="flex:0 1 170px">' + classOptions(ui.feeClass, true) + "</select></div>";
        h += '<section class="glass" style="padding:6px">';
        if (!dues.length) h += '<div class="empty">No students match.</div>';
        dues.forEach(function (x) {
          h += '<div class="row-item" style="cursor:default">' + avatarHtml(fullName(x.s)) +
            '<span class="grow"><span class="nm">' + esc(fullName(x.s)) + '</span><br><span class="meta">' + esc(x.s.class_name) + " · net " + fmtRs(x.f.net) + " · paid " + fmtRs(x.f.paid) + " · guardian " + esc(x.s.guardian || "—") + " " + esc(x.s.guardian_phone || "") + "</span></span>" +
            '<span style="text-align:right;flex:none"><b class="num">' + fmtRs(x.f.balance) + '</b><br>' + pillForFeeStatus(x.f.status) + "</span>" +
            '<span style="display:flex;flex-direction:column;gap:6px;flex:none">' +
            '<button class="btn btn-gold btn-sm" data-pay="' + x.s.id + '">Collect</button>' +
            (x.f.balance > 0 && x.s.guardian_phone ? '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/' + String(x.s.guardian_phone).replace(/[^0-9]/g, "") + "?text=" + encodeURIComponent("Assalam-o-Alaikum, this is " + (DB.settings.school_name || "the school") + ". A fee balance of " + fmtRs(x.f.balance) + " is due for " + fullName(x.s) + " (" + x.s.class_name + ") for " + (DB.settings.current_term || "this term") + ". Please arrange payment. Thank you.") + '">Remind</a>' : "") +
            "</span></div>";
        });
        h += "</section>";
        return h;
      };
      BINDS.fees = function () {
        document.getElementById("feeQ").addEventListener("input", function (e) { ui.feeQuery = e.target.value; var pos = e.target.selectionStart; render(); var q = document.getElementById("feeQ"); q.focus(); try { q.setSelectionRange(pos, pos); } catch (err) {} });
        document.getElementById("feeClass").addEventListener("change", function (e) { ui.feeClass = e.target.value; render(); });
        Array.prototype.forEach.call(document.querySelectorAll("[data-pay]"), function (b) {
          b.addEventListener("click", function () { openPaymentForm(studentById(b.getAttribute("data-pay"))); });
        });
      };

      /* ---------- Gradebook ---------- */
      VIEWS.gradebook = function () {
        var act = visibleStudents().filter(function (s) { return s.status === "Active"; });
        if (!ui.marksStudent || !studentById(ui.marksStudent)) ui.marksStudent = act.length ? act[0].id : null;
        var s = studentById(ui.marksStudent);
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Gradebook</h2><span class="sub">Marks per student, per subject</span></div>';
        h += '<div class="searchbar"><select id="gbStudent" style="flex:1 1 260px">' + studentOptions(ui.marksStudent) + "</select>" +
          (s ? '<button class="btn btn-gold" id="gbAddBtn">＋ Add marks</button>' : "") + "</div>";
        if (!s) { h += '<section class="glass"><div class="empty">No students yet.</div></section>'; return h; }
        var ms = marksFor(s.id).slice().sort(function (a, b) { return String(a.term).localeCompare(String(b.term)) || String(a.subject).localeCompare(String(b.subject)); });
        var avg = marksAvg(s.id);
        h += '<section class="glass card-pad"><div style="display:flex;gap:12px;align-items:center">' + avatarHtml(fullName(s), 48) + '<div class="grow"><div class="nm" style="font-size:17px">' + esc(fullName(s)) + '</div><div class="meta">' + esc(s.class_name) + " · " + ms.length + " entries" + (avg !== null ? " · average " + avg + "%" : "") + '</div></div><button class="btn btn-ghost btn-sm" id="gbReportBtn">Report card</button></div>';
        if (!ms.length) h += '<p class="meta" style="margin-top:12px">No marks recorded for this student yet.</p>';
        else {
          h += '<div class="tbl-wrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>Subject</th><th>Term</th><th class="right">Score</th><th class="right">%</th><th></th></tr></thead><tbody>';
          ms.forEach(function (m) {
            var pct = Math.round((Number(m.score) || 0) / (Number(m.max_score) || 100) * 100);
            h += "<tr><td><b>" + esc(m.subject) + '</b></td><td>' + esc(m.term || "") + '</td><td class="right num">' + (Number(m.score) || 0) + " / " + (Number(m.max_score) || 100) + '</td><td class="right num">' + pct + '%</td><td class="right"><button class="btn btn-ghost btn-sm" data-delmark="' + m.id + '">Delete</button></td></tr>';
          });
          h += "</tbody></table></div>";
        }
        h += "</section>";
        return h;
      };
      BINDS.gradebook = function () {
        document.getElementById("gbStudent").addEventListener("change", function (e) { ui.marksStudent = e.target.value; render(); });
        var add = document.getElementById("gbAddBtn");
        if (add) add.addEventListener("click", function () { openMarkForm(studentById(ui.marksStudent)); });
        var rc = document.getElementById("gbReportBtn");
        if (rc) rc.addEventListener("click", function () { ui.reportStudent = ui.marksStudent; go("reportcard"); });
        Array.prototype.forEach.call(document.querySelectorAll("[data-delmark]"), function (b) {
          b.addEventListener("click", function () {
            api("marks?id=eq." + b.getAttribute("data-delmark"), { method: "DELETE" }).then(function () { return reload("marks"); })
              .then(function () { toast("Mark deleted."); render(); }).catch(function (e) { toast(e.message, true); });
          });
        });
      };
      function openMarkForm(s) {
        var subjects = ["English", "Urdu", "Mathematics", "Science", "Social Studies", "Islamiat", "Computer", "Art"];
        var existing = {};
        marksFor(s.id).forEach(function (m) { existing[m.subject + "|" + m.term] = true; });
        openSheet("<h3>Add marks</h3><div class=\"sub\">" + esc(fullName(s)) + " · " + esc(s.class_name) + "</div>" +
          '<form id="mkForm"><div class="form2">' +
          '<div class="field"><label>Subject</label><select name="subject">' + subjects.map(function (x) { return "<option>" + x + "</option>"; }).join("") + '</select></div>' +
          '<div class="field"><label>Term</label><select name="term">' + ["Term 1", "Term 2", "Term 3"].map(function (x) { return '<option' + (DB.settings.current_term === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + '</select></div>' +
          '<div class="field"><label>Score</label><input type="number" name="score" min="0" step="0.5" required></div>' +
          '<div class="field"><label>Max score</label><input type="number" name="max_score" min="1" value="100" required></div></div>' +
          '<button class="btn btn-gold btn-block" type="submit" id="mkSaveBtn">Save marks</button>' +
          '<button class="btn btn-ghost btn-block" type="button" id="mkCancelBtn" style="margin-top:8px">Cancel</button></form>');
        document.getElementById("mkCancelBtn").addEventListener("click", closeSheet);
        document.getElementById("mkForm").addEventListener("submit", function (e) {
          e.preventDefault();
          var fd = new FormData(e.target);
          var btn = document.getElementById("mkSaveBtn"); btn.disabled = true; btn.textContent = "Saving…";
          var body = { student_id: s.id, subject: fd.get("subject"), term: fd.get("term"), score: Number(fd.get("score")) || 0, max_score: Number(fd.get("max_score")) || 100 };
          var dup = marksFor(s.id).filter(function (m) { return m.subject === body.subject && m.term === body.term; })[0];
          var req = dup
            ? api("marks?id=eq." + dup.id, { method: "PATCH", body: { score: body.score, max_score: body.max_score } })
            : api("marks", { method: "POST", body: body });
          req.then(function () { return reload("marks"); })
            .then(function () { closeSheet(); toast("Marks saved."); render(); })
            .catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
        });
      }

      /* ---------- Behaviour ---------- */
      VIEWS.behaviour = function () {
        var act = visibleStudents().filter(function (s) { return s.status === "Active"; });
        if (!ui.behStudent || !studentById(ui.behStudent)) ui.behStudent = act.length ? act[0].id : null;
        var s = studentById(ui.behStudent);
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Behaviour Log</h2><span class="sub">Notes per student</span></div>';
        h += '<div class="searchbar"><select id="bhStudent" style="flex:1 1 260px">' + studentOptions(ui.behStudent) + "</select>" +
          (s ? '<button class="btn btn-gold" id="bhAddBtn">＋ Add note</button>' : "") + "</div>";
        if (!s) { h += '<section class="glass"><div class="empty">No students yet.</div></section>'; return h; }
        var log = DB.behaviour.filter(function (b) { return b.student_id === s.id; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
        h += '<section class="glass" style="padding:6px">';
        if (!log.length) h += '<div class="empty">No behaviour notes for ' + esc(fullName(s)) + " yet.</div>";
        log.forEach(function (b) {
          h += '<div class="row-item" style="cursor:default"><span style="flex:none">' + (b.kind === "Positive" ? '<span class="pill green">Positive</span>' : b.kind === "Concern" ? '<span class="pill red">Concern</span>' : '<span class="pill amber">' + esc(b.kind) + "</span>") + '</span><span class="grow"><span class="nm" style="font-size:14.5px">' + esc(b.note) + '</span><br><span class="meta">' + fmtDate(b.date) + '</span></span><button class="btn btn-ghost btn-sm" data-delbeh="' + b.id + '">Delete</button></div>';
        });
        h += "</section>";
        return h;
      };
      BINDS.behaviour = function () {
        document.getElementById("bhStudent").addEventListener("change", function (e) { ui.behStudent = e.target.value; render(); });
        var add = document.getElementById("bhAddBtn");
        if (add) add.addEventListener("click", function () {
          var s = studentById(ui.behStudent);
          openSheet("<h3>Add behaviour note</h3><div class=\"sub\">" + esc(fullName(s)) + " · " + esc(s.class_name) + "</div>" +
            '<form id="bhForm"><div class="form2">' +
            '<div class="field"><label>Kind</label><select name="kind"><option>Positive</option><option>Neutral</option><option>Concern</option></select></div>' +
            '<div class="field"><label>Date</label><input type="date" name="date" value="' + todayStr() + '"></div></div>' +
            '<div class="field"><label>Note</label><textarea name="note" required placeholder="What happened?"></textarea></div>' +
            '<button class="btn btn-gold btn-block" type="submit" id="bhSaveBtn">Save note</button>' +
            '<button class="btn btn-ghost btn-block" type="button" id="bhCancelBtn" style="margin-top:8px">Cancel</button></form>');
          document.getElementById("bhCancelBtn").addEventListener("click", closeSheet);
          document.getElementById("bhForm").addEventListener("submit", function (e) {
            e.preventDefault();
            var fd = new FormData(e.target);
            var btn = document.getElementById("bhSaveBtn"); btn.disabled = true; btn.textContent = "Saving…";
            api("behaviour", { method: "POST", body: { student_id: s.id, date: fd.get("date") || todayStr(), kind: fd.get("kind"), note: String(fd.get("note") || "").trim() } })
              .then(function () { return reload("behaviour"); })
              .then(function () { closeSheet(); toast("Note saved."); render(); })
              .catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
          });
        });
        Array.prototype.forEach.call(document.querySelectorAll("[data-delbeh]"), function (b) {
          b.addEventListener("click", function () {
            api("behaviour?id=eq." + b.getAttribute("data-delbeh"), { method: "DELETE" }).then(function () { return reload("behaviour"); })
              .then(function () { toast("Note deleted."); render(); }).catch(function (e) { toast(e.message, true); });
          });
        });
      };

      /* ---------- Early Warnings ---------- */
      VIEWS.warnings = function () {
        var act = visibleStudents().filter(function (s) { return s.status === "Active"; });
        var lowAtt = act.map(function (s) { return { s: s, a: attStats(s.id) }; }).filter(function (x) { return x.a.pct !== null && x.a.pct < 85; }).sort(function (a, b) { return a.a.pct - b.a.pct; });
        var defaulters = act.map(function (s) { return { s: s, f: feeFor(s) }; }).filter(function (x) { return x.f.balance > 0; }).sort(function (a, b) { return b.f.balance - a.f.balance; });
        var lowMarks = act.map(function (s) { return { s: s, avg: marksAvg(s.id) }; }).filter(function (x) { return x.avg !== null && x.avg < 50; }).sort(function (a, b) { return a.avg - b.avg; });
        var tabs = [["attendance", "Low attendance · " + lowAtt.length], ["fees", "Fee defaulters · " + defaulters.length], ["marks", "Low marks · " + lowMarks.length]];
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Early Warnings</h2><span class="sub">Students who need attention</span></div>';
        h += '<div class="chips" style="margin-bottom:14px">' + tabs.map(function (t) { return '<button class="chip' + (ui.warnTab === t[0] ? " on" : "") + '" data-warntab="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>";
        h += '<section class="glass" style="padding:6px">';
        if (ui.warnTab === "attendance") {
          if (!lowAtt.length) h += '<div class="empty">No student is below 85% attendance.</div>';
          lowAtt.forEach(function (x) { h += warnRow(x.s, '<span class="meta">' + x.a.attended + "/" + x.a.total + ' days</span>', attPill(x.a.pct)); });
        } else if (ui.warnTab === "fees") {
          if (!defaulters.length) h += '<div class="empty">All fees are settled.</div>';
          defaulters.forEach(function (x) { h += warnRow(x.s, '<span class="meta">paid ' + fmtRs(x.f.paid) + " of " + fmtRs(x.f.net) + "</span>", '<b class="num">' + fmtRs(x.f.balance) + "</b>"); });
        } else {
          if (!lowMarks.length) h += '<div class="empty">No student is averaging below 50%.</div>';
          lowMarks.forEach(function (x) { h += warnRow(x.s, '<span class="meta">' + marksFor(x.s.id).length + " subjects</span>", '<span class="pill red">' + x.avg + "% avg</span>"); });
        }
        h += "</section>";
        return h;
        function warnRow(s, mid, right) {
          return '<button class="row-item" data-student="' + s.id + '">' + avatarHtml(fullName(s)) + '<span class="grow"><span class="nm">' + esc(fullName(s)) + '</span><br><span class="meta">' + esc(s.class_name) + '</span> ' + mid + "</span>" + right + '<span class="chev">›</span></button>';
        }
      };
      BINDS.warnings = function () {
        bindStudentRows();
        Array.prototype.forEach.call(document.querySelectorAll("[data-warntab]"), function (b) {
          b.addEventListener("click", function () { ui.warnTab = b.getAttribute("data-warntab"); render(); });
        });
      };

      /* ---------- Certificates ---------- */
      function docHeadHtml() {
        var st = DB.settings || {};
        return '<div class="doc-head"><h2>' + esc(st.school_name || "My School") + "</h2><p>" + esc(st.address || "") + "</p><p>Academic Year " + esc(st.school_year || "") + " · " + esc(st.current_term || "") + "</p></div>";
      }
      VIEWS.certificates = function () {
        var list = isTeacherMode() && teacherOwnClass ? DB.students.filter(function (s) { return s.class_name === teacherOwnClass; }) : DB.students.slice();
        if (!ui.certStudent || !studentById(ui.certStudent)) ui.certStudent = list.length ? list[0].id : null;
        var s = studentById(ui.certStudent);
        var h = '<div class="sec-head no-print" style="margin-top:4px"><h2>Certificates</h2><span class="sub">Classic print-ready documents</span></div>';
        h += '<div class="searchbar no-print"><select id="certStudentSel" style="flex:1 1 240px">' +
          list.slice().sort(function (a, b) { return fullName(a).localeCompare(fullName(b)); }).map(function (x) { return '<option value="' + x.id + '"' + (ui.certStudent === x.id ? " selected" : "") + ">" + esc(fullName(x)) + " · " + esc(x.class_name) + " · " + esc(x.status) + "</option>"; }).join("") + "</select>" +
          '<button class="chip' + (ui.certKind === "character" ? " on" : "") + '" data-certkind="character">Character Certificate</button>' +
          '<button class="chip' + (ui.certKind === "leaving" ? " on" : "") + '" data-certkind="leaving">Leaving Certificate</button></div>';
        if (!s) { h += '<section class="glass"><div class="empty">No students yet.</div></section>'; return h; }
        var st = DB.settings || {};
        if (ui.certKind === "character") {
          h += '<div class="doc">' + docHeadHtml() + "<h3 class=\"doctitle\">Character Certificate</h3>" +
            "<p>This is to certify that <b>" + esc(fullName(s)) + "</b>, student of <b>" + esc(s.class_name) + " " + esc(s.section || "A") + "</b> at " + esc(st.school_name || "this school") + " (Student No. " + esc(s.student_code) + "), has been a student here since " + fmtDate(s.admission_date) + ".</p>" +
            "<p>During their time at this school, their conduct and character have been found <b>good</b>. They have borne a good moral character, taken part in school activities, and we wish them success in their future endeavours.</p>" +
            '<div class="sig"><div>Date<br>' + fmtDate(todayStr()) + '</div><div>Class Teacher<br>' + esc(classTeacherName(s.class_name)) + '</div><div>Principal<br>' + esc(st.principal_name || "Principal") + "</div></div></div>";
        } else {
          var f = feeFor(s);
          h += '<div class="doc">' + docHeadHtml() + "<h3 class=\"doctitle\">School Leaving Certificate</h3>" +
            "<table><tr><td style=\"width:38%\">Student name</td><td><b>" + esc(fullName(s)) + "</b></td></tr>" +
            "<tr><td>Student No.</td><td>" + esc(s.student_code) + "</td></tr>" +
            "<tr><td>Class</td><td>" + esc(s.class_name) + " " + esc(s.section || "A") + "</td></tr>" +
            "<tr><td>Guardian</td><td>" + esc(s.guardian || "—") + "</td></tr>" +
            "<tr><td>Date of birth</td><td>" + fmtDate(s.dob) + "</td></tr>" +
            "<tr><td>Admission date</td><td>" + fmtDate(s.admission_date) + "</td></tr>" +
            "<tr><td>Leaving date</td><td>" + fmtDate(s.leaving_date) + "</td></tr>" +
            "<tr><td>Reason for leaving</td><td>" + esc(s.leaving_reason || "—") + "</td></tr>" +
            "<tr><td>Total fees paid</td><td>" + fmtRs(f.paid) + " (balance " + fmtRs(Math.max(f.balance, 0)) + ")</td></tr></table>" +
            "<p>Certified that the above-named student has left " + esc(st.school_name || "this school") + " as recorded above. Their conduct during their stay was satisfactory.</p>" +
            '<div class="sig"><div>Date<br>' + fmtDate(todayStr()) + '</div><div>Class Teacher<br>' + esc(classTeacherName(s.class_name)) + '</div><div>Principal<br>' + esc(st.principal_name || "Principal") + "</div></div></div>";
        }
        return h;
      };
      BINDS.certificates = function () {
        document.getElementById("certStudentSel").addEventListener("change", function (e) { ui.certStudent = e.target.value; render(); });
        Array.prototype.forEach.call(document.querySelectorAll("[data-certkind]"), function (b) {
          b.addEventListener("click", function () { ui.certKind = b.getAttribute("data-certkind"); render(); });
        });
      };

      /* ---------- Report Card ---------- */
      VIEWS.reportcard = function () {
        var act = visibleStudents().filter(function (s) { return s.status === "Active"; });
        if (!ui.reportStudent || !studentById(ui.reportStudent)) ui.reportStudent = act.length ? act[0].id : null;
        var s = studentById(ui.reportStudent);
        var h = '<div class="sec-head no-print" style="margin-top:4px"><h2>Report Card</h2><span class="sub">Printable per student</span></div>';
        h += '<div class="searchbar no-print"><select id="rcStudentSel" style="flex:1 1 240px">' + studentOptions(ui.reportStudent) + "</select></div>";
        if (!s) { h += '<section class="glass"><div class="empty">No students yet.</div></section>'; return h; }
        var st = DB.settings || {};
        var term = st.current_term || "Term 1";
        var ms = marksFor(s.id).filter(function (m) { return (m.term || "Term 1") === term; });
        var a = attStats(s.id);
        var totalScore = 0, totalMax = 0;
        ms.forEach(function (m) { totalScore += Number(m.score) || 0; totalMax += Number(m.max_score) || 100; });
        var overall = totalMax ? Math.round(totalScore * 100 / totalMax) : null;
        function grade(p) { if (p === null) return "—"; return p >= 90 ? "A+" : p >= 80 ? "A" : p >= 70 ? "B" : p >= 60 ? "C" : p >= 50 ? "D" : "F"; }
        h += '<div class="doc">' + docHeadHtml() + "<h3 class=\"doctitle\">Report Card · " + esc(term) + "</h3>" +
          "<table><tr><td style=\"width:30%\">Student</td><td><b>" + esc(fullName(s)) + "</b></td><td style=\"width:22%\">Student No.</td><td>" + esc(s.student_code) + "</td></tr>" +
          "<tr><td>Class</td><td>" + esc(s.class_name) + " " + esc(s.section || "A") + "</td><td>Class teacher</td><td>" + esc(classTeacherName(s.class_name)) + "</td></tr>" +
          "<tr><td>Attendance</td><td>" + (a.total ? a.attended + " / " + a.total + " days (" + a.pct + "%)" : "Not marked yet") + "</td><td>School year</td><td>" + esc(st.school_year || "") + "</td></tr></table>";
        if (!ms.length) h += "<p>No marks recorded for " + esc(term) + " yet. Add them in the Gradebook.</p>";
        else {
          h += "<table><tr><th>Subject</th><th>Score</th><th>Max</th><th>%</th><th>Grade</th></tr>";
          ms.forEach(function (m) {
            var pct = Math.round((Number(m.score) || 0) / (Number(m.max_score) || 100) * 100);
            h += "<tr><td>" + esc(m.subject) + "</td><td>" + (Number(m.score) || 0) + "</td><td>" + (Number(m.max_score) || 100) + "</td><td>" + pct + "%</td><td>" + grade(pct) + "</td></tr>";
          });
          h += "<tr><td><b>Overall</b></td><td><b>" + totalScore + "</b></td><td><b>" + totalMax + "</b></td><td><b>" + overall + "%</b></td><td><b>" + grade(overall) + "</b></td></tr></table>";
        }
        h += '<div class="sig"><div>Class Teacher<br>' + esc(classTeacherName(s.class_name)) + '</div><div>Principal<br>' + esc(st.principal_name || "Principal") + "</div></div></div>";
        return h;
      };
      BINDS.reportcard = function () {
        document.getElementById("rcStudentSel").addEventListener("change", function (e) { ui.reportStudent = e.target.value; render(); });
      };

      /* ---------- Settings ---------- */
      VIEWS.settings = function () {
        var st = DB.settings || {};
        var fs = feeStructure();
        var h = '<div class="sec-head" style="margin-top:4px"><h2>Settings</h2><span class="sub">Saved to the shared database — everyone sees the same values</span></div>';
        h += '<section class="glass card-pad"><h3 style="margin:0 0 12px;font-size:18px">Appearance &amp; mode</h3>' +
          '<div class="field"><label>Theme</label><div class="chips" id="themeChips">' +
          ["dark", "light", "system"].map(function (t) { return '<button class="chip' + (themeChoice === t ? " on" : "") + '" data-theme-choice="' + t + '">' + (t === "dark" ? "🌙 Dark" : t === "light" ? "☀️ Light" : "◐ System") + "</button>"; }).join("") + "</div></div>" +
          '<div class="field"><label>Mode</label><div class="chips">' +
          '<button class="chip' + (mode === "principal" ? " on" : "") + '" data-mode-choice="principal">Principal — full access, salaries visible</button>' +
          '<button class="chip' + (mode === "teacher" ? " on" : "") + '" data-mode-choice="teacher">Teacher — own class only</button></div></div>' +
          '<div class="field"><label>Teacher mode · my class</label><select id="ownClassSel">' + classOptions(teacherOwnClass || "", false).replace('<option value="' + esc(teacherOwnClass) + '"', '<option value="' + esc(teacherOwnClass) + '" selected') + "</select></div>" +
          "</section>";
        if (isTeacherMode()) { h += '<section class="glass card-pad" style="margin-top:14px"><p class="meta" style="margin:0">School details and fees are edited in Principal mode.</p></section>'; return h; }
        h += '<form id="setForm"><section class="glass card-pad" style="margin-top:14px"><h3 style="margin:0 0 12px;font-size:18px">School details</h3><div class="form2">' +
          sf("School name", "school_name", st.school_name) + sf("Principal name", "principal_name", st.principal_name) +
          sf("Address", "address", st.address) + sf("School year", "school_year", st.school_year) +
          '<div class="field"><label>Current term</label><select name="current_term">' + ["Term 1", "Term 2", "Term 3"].map(function (x) { return '<option' + (st.current_term === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></div>" +
          "</div></section>" +
          '<section class="glass card-pad" style="margin-top:14px"><h3 style="margin:0 0 12px;font-size:18px">Fee structure · PKR per term</h3><div class="form2">' +
          sortedClasses().map(function (c) { return sf("Tuition · " + c.name, "tuition__" + c.name, (fs.tuition || {})[c.name] || 0, "number"); }).join("") +
          sf("Books", "books", fs.books || 0, "number") + sf("Lunch", "lunch", fs.lunch || 0, "number") +
          sf("Transport", "transport", fs.transport || 0, "number") + sf("Sibling discount %", "sibling_discount", fs.sibling_discount == null ? 10 : fs.sibling_discount, "number") +
          '</div><button class="btn btn-gold btn-block" type="submit" id="setSaveBtn" style="margin-top:6px">Save settings</button></section></form>';
        return h;
        function sf(l, name, val, type) { return '<div class="field"><label>' + l + '</label><input type="' + (type || "text") + '" name="' + esc(name) + '" value="' + esc(val == null ? "" : val) + '"></div>'; }
      };
      BINDS.settings = function () {
        bindThemeChips();
        Array.prototype.forEach.call(document.querySelectorAll("[data-mode-choice]"), function (b) {
          b.addEventListener("click", function () { setMode(b.getAttribute("data-mode-choice")); render(); });
        });
        document.getElementById("ownClassSel").addEventListener("change", function (e) {
          teacherOwnClass = e.target.value; localStorage.setItem("sms-teacher-class", teacherOwnClass);
          toast("Your class is now " + teacherOwnClass + "."); renderNav();
        });
        var form = document.getElementById("setForm");
        if (form) form.addEventListener("submit", function (e) {
          e.preventDefault();
          var fd = new FormData(e.target);
          var btn = document.getElementById("setSaveBtn"); btn.disabled = true; btn.textContent = "Saving…";
          var fs = JSON.parse(JSON.stringify(feeStructure()));
          fs.tuition = fs.tuition || {};
          sortedClasses().forEach(function (c) { fs.tuition[c.name] = Number(fd.get("tuition__" + c.name)) || 0; });
          fs.books = Number(fd.get("books")) || 0; fs.lunch = Number(fd.get("lunch")) || 0; fs.transport = Number(fd.get("transport")) || 0;
          fs.sibling_discount = Number(fd.get("sibling_discount")) || 0;
          var body = {
            school_name: String(fd.get("school_name") || "").trim(), principal_name: String(fd.get("principal_name") || "").trim(),
            address: String(fd.get("address") || "").trim(), school_year: String(fd.get("school_year") || "").trim(),
            current_term: fd.get("current_term"), fee_structure: fs, updated_at: new Date().toISOString()
          };
          api("settings?id=eq.1", { method: "PATCH", body: body, prefer: "return=representation" })
            .then(function () { return reload("settings"); })
            .then(function () { applyBrand(); toast("Settings saved."); render(); })
            .catch(function (err) { btn.disabled = false; btn.textContent = "Try again"; toast(err.message, true); });
        });
      };

      /* ---------- More ---------- */
      VIEWS.more = function () {
        var tiles = [
          ["enroll", "Enrollment", "Add a new student"],
          ["teachers", "Teachers", "Staff, timings" + (isTeacherMode() ? "" : ", salaries")],
          ["classes", "Class Summary", "Every grade at a glance"],
          ["teacherview", "Teacher View", "One class roster"],
          ["gradebook", "Gradebook", "Marks & averages"],
          ["behaviour", "Behaviour", "Notes per student"],
          ["warnings", "Early Warnings", "Attendance, fees, marks"],
          ["certificates", "Certificates", "Character & leaving"],
          ["reportcard", "Report Card", "Printable, per student"],
          ["settings", "Settings", "School, fees, theme, mode"]
        ];
        var h = '<div class="sec-head" style="margin-top:4px"><h2>More</h2><span class="sub">' + esc((DB.settings || {}).school_name || "") + "</span></div>";
        h += '<div class="more-grid">' + tiles.map(function (t) {
          return '<button class="glass more-tile" data-nav="' + t[0] + '"><span class="tic">' + icon(t[0]) + "</span><b>" + t[1] + "</b><span>" + t[2] + "</span></button>";
        }).join("") + "</div>";
        h += '<section class="glass card-pad" style="margin-top:14px"><div class="kv"><span class="k">Mode</span><span class="v">' + (isTeacherMode() ? "Teacher" + (teacherOwnClass ? " · " + esc(teacherOwnClass) : "") : "Principal") + '</span></div><div class="kv"><span class="k">Data</span><span class="v">Live · shared database</span></div><div class="kv"><span class="k">Students / Teachers / Receipts</span><span class="v">' + DB.students.length + " / " + DB.teachers.length + " / " + DB.payments.length + "</span></div></section>";
        return h;
      };
      BINDS.more = function () { renderNav(); };

      /* ================= theme & mode ================= */
      var themeChoice = localStorage.getItem("sms-theme") || "dark";
      function applyTheme() {
        var t = themeChoice;
        if (t === "system") t = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", t);
        document.getElementById("themeBtn").textContent = themeChoice === "light" ? "☀️" : themeChoice === "system" ? "◐" : "🌙";
      }
      function bindThemeChips() {
        Array.prototype.forEach.call(document.querySelectorAll("[data-theme-choice]"), function (b) {
          b.addEventListener("click", function () { themeChoice = b.getAttribute("data-theme-choice"); localStorage.setItem("sms-theme", themeChoice); applyTheme(); render(); });
        });
      }
      document.getElementById("themeBtn").addEventListener("click", function () {
        themeChoice = themeChoice === "dark" ? "light" : themeChoice === "light" ? "system" : "dark";
        localStorage.setItem("sms-theme", themeChoice); applyTheme();
        toast("Theme: " + themeChoice);
      });
      function setMode(m) {
        mode = m; localStorage.setItem("sms-mode", m);
        document.getElementById("modeChip").textContent = m === "teacher" ? "Teacher" : "Principal";
        renderNav();
      }
      document.getElementById("modeChip").addEventListener("click", function () {
        setMode(isTeacherMode() ? "principal" : "teacher");
        toast(isTeacherMode() ? "Teacher mode — showing " + (teacherOwnClass || "all classes") + ", salaries hidden." : "Principal mode — full access.");
        render();
      });

      /* ================= data loading / boot ================= */
      function reload(table) {
        var queries = { settings: "select=*", students: "select=*", teachers: "select=*", classes: "select=*&order=sort_order.asc", payments: "select=*", attendance: "select=*", marks: "select=*", behaviour: "select=*" };
        return loadTable(table, queries[table]).then(function (rows) {
          if (table === "settings") DB.settings = rows && rows[0] ? rows[0] : null;
          else DB[table] = rows || [];
        });
      }
      function applyBrand() {
        var st = DB.settings || {};
        document.getElementById("brandName").textContent = st.school_name || "My School";
        document.getElementById("brandSub").textContent = (st.school_year || "") + (st.current_term ? " · " + st.current_term : "");
        document.getElementById("brandMark").textContent = initials(st.school_name || "S");
        document.title = (st.school_name || "School") + " · Management System";
      }
      function boot() {
        applyTheme();
        document.getElementById("modeChip").textContent = isTeacherMode() ? "Teacher" : "Principal";
        Promise.all([reload("settings"), reload("students"), reload("teachers"), reload("classes"), reload("payments"), reload("attendance"), reload("marks"), reload("behaviour")])
          .then(function () {
            applyBrand();
            if (isTeacherMode() && teacherOwnClass) ui.attClass = teacherOwnClass;
            renderNav();
            render();
          })
          .catch(function (err) {
            document.getElementById("view").innerHTML = '<section class="glass card-pad" style="margin-top:20px"><h2 class="serif" style="margin-top:0">Could not reach the school database</h2><p class="meta">' + esc(err.message) + '</p><button class="btn btn-gold" onclick="location.reload()">Retry</button></section>';
          });
      }
      boot();
    