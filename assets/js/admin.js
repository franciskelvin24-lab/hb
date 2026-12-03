/* ==========================================================================
   HomeBasket — admin area: shell, overview, orders (+detail, quotation flow),
   products, reports. Other sections register themselves from suppliers.js,
   deliveries.js and business.js. NOTE: there is no real login yet.
   ========================================================================== */
(function () {
  "use strict";
  var HB = window.HB, A = (HB.admin = HB.admin || { sections: {} });
  var esc = HB.escapeHtml, fmt = HB.formatNaira;
  A.ORDER = ["overview", "orders", "products", "brands", "suppliers", "supplier-products", "supplier-applications", "sourcing", "deliveries", "quotes", "reports"];
  A.ui = { orders: { q: "", status: "", sort: "date-desc" } };
  A.snap = null;
  A.byId = function (arr, id, key) { key = key || "id"; for (var i = 0; i < arr.length; i++) if (arr[i][key] === id) return arr[i]; return null; };
  A.supplierName = function (snap, id) { var s = A.byId(snap.suppliers, id); return s ? s.name : id; };
  A.act = function (promise, okMsg) { return HB.run(promise, okMsg).then(function (r) { return A.refresh().then(function () { return r; }); }, function () {}); };
  A.refresh = function () { return HB.api.getSnapshot().then(function (s) { A.snap = s; A.render(); }); };
  A.cost = function (snap, supplierId, productId) {
    var sp = snap.supplierProducts.filter(function (x) { return x.supplierId === supplierId && x.productId === productId; })[0];
    return sp ? sp.cost : null;
  };
  A.promptNote = function (title, label, preset) {
    return new Promise(function (resolve) {
      var got = null, ctl = HB.modal({ title: title, body: '<div class="field"><label for="pn-text">' + esc(label) + '</label><textarea id="pn-text" rows="3">' + esc(preset || "") + "</textarea></div>",
        actions: [{ label: "Cancel", cls: "btn-outline" }, { label: "Save", cls: "btn-primary", onClick: function (c) { got = c.el.querySelector("#pn-text").value.trim(); } }],
        onClose: function () { resolve(got); }, onOpen: function (c) { c.el.querySelector("#pn-text").focus(); } });
      return ctl;
    });
  };
  A.table = function (heads, rows, empty) {
    if (!rows) return '<p class="muted">' + (empty || "Nothing to show.") + "</p>";
    return '<div class="table-wrap"><table class="table"><thead><tr>' + heads.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  };
  A.deliveryOf = function (snap, o) { return A.byId(snap.deliveries, o.deliveryId); };
  A.orderTotal = function (o) { return o.confirmedTotal !== null && o.confirmedTotal !== undefined ? o.confirmedTotal : o.totalEst; };

  /* ---------- warnings (supplier prices/stock may have changed) ---------- */
  A.warningsFor = function (o, snap) {
    var w = [], stale = 0, short = [];
    snap.sourcing.filter(function (s) { return s.orderRef === o.ref; }).forEach(function (sr) {
      sr.lines.forEach(function (l) {
        var sp = snap.supplierProducts.filter(function (x) { return x.supplierId === sr.supplierId && x.productId === l.productId; })[0];
        if (sp && HB.daysAgo(sp.updatedAt) >= 3) stale++;
        if (sp && sp.availability !== "available") short.push(l.name);
      });
      if (sr.response) sr.response.lines.forEach(function (rl) {
        var il = sr.lines.filter(function (x) { return x.productId === rl.productId; })[0]; if (!il) return;
        if (rl.proposedUnitCost > il.indicativeCost) w.push("Supplier proposed a higher cost for " + il.name + " (" + fmt(il.indicativeCost) + " → " + fmt(rl.proposedUnitCost) + ").");
        if (rl.proposedQty < il.qty) w.push("Supplier can supply only " + rl.proposedQty + " of " + il.qty + " for " + il.name + ".");
      });
      if (sr.status === "Declined") w.push(sr.ref + " was declined. Choose another supplier and create a new request.");
      if (sr.notificationStatus === "Failed") w.push("The notification for " + sr.ref + " failed. Retry it or contact the supplier manually (Sourcing section).");
    });
    if (stale) w.push(stale + " supplier price(s) were last updated 3+ days ago and may have changed.");
    if (short.length) w.push("Supplier stock is low or unavailable for: " + short.filter(function (v, i, a) { return a.indexOf(v) === i; }).join(", ") + ".");
    if (o.timeline.some(function (e) { return e.status === "Unassigned items"; })) w.push("Some items had no supplier selected. Create a sourcing request manually.");
    var changed = o.lines.filter(function (l) { var p = A.byId(snap.products, l.productId); return p && p.price !== l.unitPrice; }).map(function (l) { return l.name; });
    if (changed.length) w.push("Catalogue price changed since the customer ordered: " + changed.join(", ") + ". The customer's snapshot price remains until a quotation is issued and approved.");
    return w;
  };

  /* ---------- orders table (shared by overview + orders) ---------- */
  function ordersTable(list, snap) {
    var rows = list.map(function (o) {
      var d = A.deliveryOf(snap, o), n = o.sourcingIds.length;
      return '<tr><td><a href="#orders/' + o.ref + '"><strong>' + o.ref + "</strong></a>" + (o.sample ? '<br><small class="muted">Sample record</small>' : "") + "</td><td>" + esc(o.customer.name) + '<br><small class="muted">' + esc(o.customer.area) + "</small></td><td>" + HB.formatDateTime(o.createdAt) + "</td><td>" +
        fmt(A.orderTotal(o)) + (o.confirmedTotal !== null ? '<br><small class="muted">confirmed</small>' : '<br><small class="muted">estimate</small>') + "</td><td>" + HB.badge(o.paymentStatus) + "</td><td>" + HB.badge(o.status) + (o.delayed ? " " + HB.badge("Delayed") : "") +
        '</td><td>' + n + " request" + (n === 1 ? "" : "s") + "</td><td>" + (d ? HB.badge(d.cancelled ? "Cancelled" : d.status) : "-") + "</td></tr>";
    }).join("");
    return A.table(["Reference", "Customer", "Date", "Amount", "Payment", "Fulfilment", "Sourcing", "Delivery"], rows, "No orders match.");
  }

  /* ---------- overview ---------- */
  A.sections.overview = { label: "Overview", render: function (root, snap) {
    var active = snap.orders.filter(function (o) { return o.status !== "Cancelled"; });
    var apps = snap.supplierApplications || [];
    var appCards = [
      ["Supplier applications", apps.length, "public applications"],
      ["Pending review", apps.filter(function (a) { return a.status === "Pending Review"; }).length, "new applications"],
      ["Approved", apps.filter(function (a) { return a.status === "Approved"; }).length, "ready for supplier account setup"],
      ["Rejected", apps.filter(function (a) { return a.status === "Rejected"; }).length, "applications declined"]
    ].map(function (c) { return '<div class="stat-card"><p class="stat-label">' + c[0] + '</p><p class="stat-value">' + c[1] + '</p><p class="stat-note">' + c[2] + "</p></div>"; }).join("");
    var cards = [
      ["Orders", snap.orders.length, "stored in this browser"],
      ["Estimated sales", fmt(active.reduce(function (s, o) { return s + A.orderTotal(o); }, 0)), "excluding cancelled; not payments received"],
      ["Pending supplier confirmations", snap.sourcing.filter(function (s) { return s.status === "New Request"; }).length, "requests awaiting a supplier reply"],
      ["Active deliveries", snap.deliveries.filter(function (d) { return !d.cancelled && ["Assigned", "Ready for Pickup", "Picked Up", "Out for Delivery"].indexOf(d.status) > -1; }).length, "assigned to out for delivery"],
      ["Quotation requests", snap.businessQuotes.filter(function (b) { return ["New Request", "Under Review", "Quotation Prepared", "Awaiting Customer Approval", "Revision Requested"].indexOf(b.status) > -1; }).length, "business enquiries to answer"]
    ].map(function (c) { return '<div class="stat-card"><p class="stat-label">' + c[0] + '</p><p class="stat-value">' + c[1] + '</p><p class="stat-note">' + c[2] + "</p></div>"; }).join("");
    var failed = snap.notifications.filter(function (n) { return n.direction === "outbound" && n.status === "Failed"; }).length;
    var recent = snap.orders.slice().sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); }).slice(0, 5);
    root.innerHTML = '<div class="dash-head"><h1>Overview</h1></div><div class="stat-grid">' + appCards + cards + "</div>" +
      (failed ? '<div class="alert alert-warn">' + failed + ' supplier notification(s) failed. <a href="#sourcing">Review in Sourcing</a>.</div>' : "") +
      '<section class="form-card"><div class="row-between"><h2>Recent orders</h2><a class="btn btn-outline btn-sm" href="#orders">All orders</a></div>' + ordersTable(recent, snap) + "</section>";
  } };

  /* ---------- orders list ---------- */
  A.sections.orders = { label: "Customer Orders", render: function (root, snap, arg) {
    if (arg) return orderDetail(root, snap, arg);
    var u = A.ui.orders;
    root.innerHTML = '<div class="dash-head"><h1>Customer Orders</h1></div><section class="form-card"><div class="filters">' +
      '<div class="field"><label for="of-q">Search</label><input id="of-q" type="search" placeholder="Reference or customer" value="' + esc(u.q) + '"></div>' +
      '<div class="field"><label for="of-status">Status</label><select id="of-status"><option value="">All</option>' + HB.ORDER_STAGES.concat(["Cancelled", "Delayed"]).map(function (s) { return "<option" + (u.status === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></div>" +
      '<div class="field"><label for="of-sort">Sort</label><select id="of-sort"><option value="date-desc">Newest first</option><option value="date-asc">Oldest first</option><option value="amount-desc">Amount: high to low</option><option value="amount-asc">Amount: low to high</option></select></div></div>' +
      '<div id="orders-table"></div></section>';
    var sortEl = root.querySelector("#of-sort"); sortEl.value = u.sort;
    function draw() {
      var q = u.q.toLowerCase();
      var list = snap.orders.filter(function (o) {
        if (u.status === "Delayed" ? !o.delayed : (u.status && o.status !== u.status)) return false;
        return !q || (o.ref + " " + o.customer.name).toLowerCase().indexOf(q) > -1;
      }).sort(function (a, b) {
        if (u.sort === "amount-desc") return A.orderTotal(b) - A.orderTotal(a); if (u.sort === "amount-asc") return A.orderTotal(a) - A.orderTotal(b);
        return u.sort === "date-asc" ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt);
      });
      root.querySelector("#orders-table").innerHTML = ordersTable(list, snap);
    }
    root.querySelector("#of-q").addEventListener("input", function (e) { u.q = e.target.value.trim(); draw(); });
    root.querySelector("#of-status").addEventListener("change", function (e) { u.status = e.target.value; draw(); });
    sortEl.addEventListener("change", function (e) { u.sort = e.target.value; draw(); });
    draw();
  } };

  /* ---------- order detail ---------- */
  function orderDetail(root, snap, ref) {
    var o = A.byId(snap.orders, ref, "ref");
    if (!o) { root.innerHTML = '<p>Order not found.</p><a href="#orders">Back to orders</a>'; return; }
    var d = A.deliveryOf(snap, o), srs = snap.sourcing.filter(function (s) { return s.orderRef === ref; });
    var q = o.quotationId ? A.byId(snap.quotations, o.quotationId) : null;
    var warns = A.warningsFor(o, snap), closed = o.status === "Cancelled" || o.status === "Delivered";
    var paymentReady = o.sample || o.paymentStatus.indexOf("Payment Successful") === 0;

    var itemRows = o.lines.map(function (l) {
      var sid = snap.preferred[l.productId], cost = sid ? A.cost(snap, sid, l.productId) : null;
      var opts = snap.supplierProducts.filter(function (sp) { return sp.productId === l.productId; }).map(function (sp) {
        var s = A.byId(snap.suppliers, sp.supplierId);
        return '<option value="' + s.id + '"' + (s.id === sid ? " selected" : "") + (s.status === "Suspended" ? " disabled" : "") + ">" + esc(s.name) + " (" + s.status + ", " + fmt(sp.cost) + ")</option>";
      }).join("");
      var margin = cost !== null ? Math.round((l.unitPrice - cost) / l.unitPrice * 100) + "%" : "-";
      return "<tr><td>" + esc(l.name) + '<br><small class="muted">' + esc(l.unit) + "</small></td><td>" + l.qty + "</td><td>" + fmt(l.unitPrice) + "</td><td>" + fmt(l.qty * l.unitPrice) + "</td>" +
        '<td class="admin-only"><label class="sr-only" for="ps-' + l.productId + '">Preferred supplier for ' + esc(l.name) + '</label><select id="ps-' + l.productId + '" data-pref="' + l.productId + '"><option value="">None</option>' + opts + "</select></td><td class=\"admin-only\">" + (cost !== null ? fmt(cost) : "-") + "</td><td class=\"admin-only\">" + margin + "</td></tr>";
    }).join("");

    var srList = srs.length ? srs.map(function (s) {
      return "<li><strong>" + s.ref + "</strong> · " + esc(A.supplierName(snap, s.supplierId)) + " " + HB.badge(s.status) + " " + HB.badge(s.notificationStatus || "No notification") + "<br><small class=\"muted\">" + s.lines.map(function (l) { return l.qty + " × " + esc(l.name); }).join(", ") + "</small></li>";
    }).join("") : '<li class="muted">No sourcing requests.</li>';

    var qHtml;
    if (!q) qHtml = '<p class="muted">No quotation prepared yet.</p>' + (closed ? "" : '<button type="button" class="btn btn-primary" data-act="prep-quote">Prepare final quotation</button>');
    else {
      var btns = "";
      if (q.status === "Draft") btns = q.requiresApproval ? '<button type="button" class="btn btn-primary" data-act="qstatus" data-status="Awaiting Customer Approval">Send for customer approval</button>' : '<button type="button" class="btn btn-primary" data-act="qstatus" data-status="Approved">Confirm (no change from what the customer saw)</button>';
      if (q.status === "Awaiting Customer Approval") btns = '<button type="button" class="btn btn-primary" data-act="qdecision" data-status="Approved">Record customer approval</button> <button type="button" class="btn btn-outline" data-act="qdecision" data-status="Revision Requested">Customer requested changes</button> <button type="button" class="btn btn-outline" data-act="qdecision" data-status="Rejected">Record customer rejection</button> <button type="button" class="btn btn-ghost" data-act="qstatus" data-status="Expired">Mark expired</button>';
      if (q.status === "Revision Requested") btns = '<button type="button" class="btn btn-primary" data-act="qstatus" data-status="Awaiting Customer Approval">Send revised quotation</button> <button type="button" class="btn btn-outline" data-act="qdecision" data-status="Rejected">Mark as rejected</button>';
      if (!closed && (q.status === "Draft" || q.status === "Expired" || q.status === "Awaiting Customer Approval" || q.status === "Revision Requested")) btns += ' <button type="button" class="btn btn-outline" data-act="prep-quote">Prepare a new quotation</button>';
      qHtml = "<p>" + HB.badge(q.status) + " " + q.id + (q.requiresApproval ? " · " + HB.badge("Customer approval required") : "") + '</p><div class="table-wrap"><table class="table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>' +
        q.lines.map(function (l) { return "<tr><td>" + esc(l.name) + (l.note ? '<br><small class="muted">' + esc(l.note) + "</small>" : "") + "</td><td>" + l.qty + "</td><td>" + fmt(l.unitPrice) + "</td><td>" + fmt(l.qty * l.unitPrice) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
        "<p>Delivery fee " + fmt(q.deliveryFee) + " · <strong>Total " + fmt(q.total) + "</strong> (customer saw " + fmt(q.originalTotal) + ")<br><small class=\"muted\">Valid until " + HB.formatDateTime(q.expiresAt) + "</small></p>" +
        (btns ? '<div class="btn-row">' + btns + "</div>" : "") + '<details><summary>History</summary><ul class="activity">' + q.history.map(function (h) { return "<li>" + esc(h.status) + ' <small class="muted">' + HB.formatDateTime(h.at) + (h.note ? " · " + esc(h.note) : "") + "</small></li>"; }).join("") + "</ul></details>";
    }

    var partnerOpts = snap.partners.map(function (p) { return '<option value="' + p.id + '"' + (d && d.partnerId === p.id ? " selected" : "") + ">" + esc(p.name) + (p.available ? "" : " (unavailable)") + "</option>"; }).join("");
    var tlHtml = o.timeline.slice().reverse().map(function (e) {
      return '<li class="src-' + e.source + '"><strong>' + esc(e.status) + "</strong> " + '<span class="badge badge-neutral">' + (e.source === "internal" || e.source === "sourcing" ? "internal" : e.source) + "</span> <small class=\"muted\">" + HB.formatDateTime(e.at) + "</small>" + (e.note ? "<br>" + esc(e.note) : "") + "</li>";
    }).join("");

    root.innerHTML = '<div class="dash-head"><div><a href="#orders">← All orders</a><h1>' + o.ref + "</h1></div><p>" + HB.badge(o.status) + (o.delayed ? " " + HB.badge("Delayed") : "") + " " + HB.badge(o.paymentStatus) + "</p></div>" +
      (warns.length ? '<div class="alert alert-warn"><strong>Check before confirming</strong><ul>' + warns.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" : "") +
      '<div class="status-grid"><section class="form-card"><h2>Customer order status</h2><p>' + HB.badge(o.status) + '</p><div class="btn-row">' +
        '<button type="button" class="btn btn-outline btn-sm" data-act="ostatus" data-status="Sourcing"' + (o.status === "Confirmed" ? "" : " disabled") + '>Mark Sourcing</button>' +
        '<button type="button" class="btn btn-outline btn-sm" data-act="ostatus" data-status="Packed"' + (o.status === "Sourcing" ? "" : " disabled") + ">Mark Packed</button>" +
        (o.delayed ? '<button type="button" class="btn btn-outline btn-sm" data-act="ostatus" data-status="Not delayed">Clear delay</button>' : '<button type="button" class="btn btn-outline btn-sm" data-act="delay"' + (closed ? " disabled" : "") + ">Mark delayed</button>") +
        '<button type="button" class="btn btn-danger btn-sm" data-act="cancel"' + (closed ? " disabled" : "") + ">Cancel order</button></div><p class=\"note\">Supplier sourcing is blocked until an approved quotation has a successful payment status.</p></section>" +
      '<section class="form-card"><h2>Supplier sourcing</h2><ul class="activity">' + srList + '</ul><div class="btn-row"><button type="button" class="btn btn-outline btn-sm" data-act="new-sr"' + (closed || !paymentReady ? " disabled" : "") + '>Create sourcing request</button> <a class="btn btn-ghost btn-sm" href="#sourcing">Sourcing</a></div>' + (!paymentReady ? '<p class="note">Supplier assignment is disabled until successful payment is recorded.</p>' : "") + "</section>" +
      '<section class="form-card"><h2>Delivery</h2>' + (d ? "<p>" + HB.badge(d.cancelled ? "Cancelled" : d.status) + "</p><p>Estimated fee: " + fmt(d.estFee) + "<br>Actual cost: " + (d.actualCost !== null ? fmt(d.actualCost) : "not recorded") + '</p><div class="field"><label for="dp-sel">Delivery partner</label><select id="dp-sel"><option value="">Unassigned</option>' + partnerOpts + '</select></div><button type="button" class="btn btn-outline btn-sm" data-act="assign"' + (closed ? " disabled" : "") + '>Save assignment</button> <a class="btn btn-ghost btn-sm" href="#deliveries">Deliveries</a>' : "<p>No delivery record.</p>") + "</section></div>" +
      '<section class="form-card"><h2>Customer and delivery details</h2><dl class="review-list"><div><dt>Name</dt><dd>' + esc(o.customer.name) + "</dd></div><div><dt>Phone</dt><dd>" + esc(o.customer.phone) + "</dd></div><div><dt>Area</dt><dd>" + esc(o.customer.area) + "</dd></div><div><dt>Address</dt><dd>" + esc(o.customer.address) + "</dd></div><div><dt>Instructions</dt><dd>" + esc(o.customer.instructions || "None") + "</dd></div><div><dt>Delivery option</dt><dd>" + (o.deliveryOption === "scheduled" ? "Scheduled for " + esc(o.scheduledDate) : "Standard") + "</dd></div></dl></section>" +
      '<section class="form-card"><h2>Items and price breakdown</h2><p class="note">Selling prices are the customer snapshot. Shaded columns are admin-only. Changing the preferred supplier affects future routing only.</p>' +
        A.table(["Item", "Qty", "Selling price", "Line total", "Preferred supplier", "Supplier cost", "Margin"], itemRows) +
        '<dl class="summary-rows"><div><dt>Items subtotal</dt><dd>' + fmt(o.subtotalEst) + "</dd></div><div><dt>Delivery fee estimate</dt><dd>" + fmt(o.deliveryFeeEst) + "</dd></div><div><dt>Estimated total</dt><dd>" + fmt(o.totalEst) + '</dd></div><div class="total"><dt>Confirmed total</dt><dd>' + (o.confirmedTotal !== null ? fmt(o.confirmedTotal) : "Not yet confirmed") + "</dd></div></dl></section>" +
      '<section class="form-card"><h2>Final quotation</h2>' + qHtml + '</section><section class="form-card"><h2>Timeline</h2><ul class="activity">' + tlHtml + "</ul></section>";

    root.querySelectorAll("[data-pref]").forEach(function (sel) {
      sel.addEventListener("change", function () { HB.run(HB.api.setPreferredSupplier(sel.dataset.pref, sel.value), "Preferred supplier updated.").then(function (r) { if (r.warning) HB.toast(r.warning, "error"); return A.refresh(); }, function () { return A.refresh(); }); });
    });
    root.addEventListener("click", function handler(e) {
      var b = e.target.closest("[data-act]"); if (!b || !root.contains(b)) return;
      var act = b.dataset.act, st = b.dataset.status;
      if (act === "ostatus") A.act(HB.api.updateOrderStatus(ref, st), "Order updated.");
      else if (act === "delay") A.promptNote("Mark order delayed", "Message shown to the customer", "Your order is delayed. HomeBasket will update you.").then(function (n) { if (n) A.act(HB.api.updateOrderStatus(ref, "Delayed", n), "Marked as delayed."); });
      else if (act === "cancel") HB.confirm("Cancel order " + ref + "? This cannot be undone.", { title: "Cancel order", confirmLabel: "Cancel order", danger: true }).then(function (ok) { if (ok) A.act(HB.api.updateOrderStatus(ref, "Cancelled", "Order cancelled by admin."), "Order cancelled."); });
      else if (act === "assign") A.act(HB.api.assignDelivery(d.id, root.querySelector("#dp-sel").value), "Delivery assignment saved.");
      else if (act === "new-sr") newSourcingModal(o, snap);
      else if (act === "prep-quote") quoteModal(o, srs, snap);
      else if (act === "qstatus") HB.confirm("Change quotation " + q.id + " to “" + st + "”?", { confirmLabel: "Yes, continue" }).then(function (ok) { if (ok) A.act(HB.api.updateQuotationStatus(q.id, st), "Quotation updated."); });
      else if (act === "qdecision") {
        var qMsg = st === "Approved" ? "approved" : (st === "Revision Requested" ? "requested changes to" : "rejected");
        var qNote = st === "Rejected" ? "The order will be cancelled." : (st === "Revision Requested" ? "A revised quotation is needed before the order can continue." : "The order will await payment; approval does not start sourcing.");
        HB.confirm("Record that the customer " + qMsg + " quotation " + q.id + "? " + qNote, { title: "Record customer decision", confirmLabel: "Record", danger: st === "Rejected" }).then(function (ok) { if (ok) A.act(HB.api.recordCustomerQuotationApproval(q.id, st), "Decision recorded."); });
      }
    });
    A._detailHandler = true;
  }

  function newSourcingModal(o, snap) {
    var sup = snap.suppliers.filter(function (s) { return s.status !== "Suspended"; });
    var ctl = HB.modal({ title: "Create sourcing request", wide: true, body: '<div class="field"><label for="nsr-sup">Supplier</label><select id="nsr-sup">' + sup.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + " (" + s.status + ")</option>"; }).join("") + '</select></div><div id="nsr-lines"></div><p class="note">Only the ticked items are sent to this supplier, never the whole customer order or the customer\'s details.</p>',
      actions: [{ label: "Cancel", cls: "btn-outline" }, { label: "Create request", cls: "btn-primary", onClick: function (c) {
        var assignments = [].map.call(c.el.querySelectorAll("#nsr-lines input[type=checkbox]:checked"), function (input) {
          var row = input.closest("[data-pid]");
          return { productId: input.value, qty: row.querySelector(".assign-qty").value };
        });
        if (!assignments.length) { HB.toast("Tick at least one item.", "error"); return false; }
        return A.act(HB.api.createSourcingRequest(o.ref, c.el.querySelector("#nsr-sup").value, assignments), "Sourcing request created.").then(function (r) { return r ? undefined : false; });
      } }] });
    function draw() {
      var sid = ctl.el.querySelector("#nsr-sup").value;
      ctl.el.querySelector("#nsr-lines").innerHTML = o.lines.map(function (l) {
        var cost = A.cost(snap, sid, l.productId), supplierProduct = snap.supplierProducts.filter(function (sp) { return sp.supplierId === sid && sp.productId === l.productId; })[0];
        var assigned = snap.sourcing.filter(function (s) { return s.orderRef === o.ref && s.status !== "Declined"; }).reduce(function (n, sr) {
          return n + sr.lines.filter(function (x) { return x.productId === l.productId; }).reduce(function (total, x) {
            var response = sr.response && A.byId(sr.response.lines, l.productId, "productId");
            return total + (response ? Math.min(x.qty, response.proposedQty) : x.qty);
          }, 0);
        }, 0);
        var remaining = Math.max(0, l.qty - assigned);
        var unavailable = !supplierProduct || supplierProduct.availability === "unavailable";
        var compare = supplierProduct ? "Supplier unit: " + esc(supplierProduct.measurement || "not stated") + " · packaging: " + esc(supplierProduct.packaging || "not stated") +
          " · capacity: " + esc(supplierProduct.capacity || "not stated") + " · minimum: " + esc(supplierProduct.minimumOrder || "not stated") +
          " · " + esc(supplierProduct.availability) : "not supplied by this supplier";
        return '<div class="check-row" data-pid="' + l.productId + '"><label><input type="checkbox" value="' + l.productId + '"' + (cost === null || unavailable || remaining < 1 ? " disabled" : "") + "> " + esc(l.name) +
          " · requested " + l.qty + " × " + esc(l.measurement || l.unit) + (l.brand ? " · " + esc(l.brand) : "") + (l.packaging ? " · " + esc(l.packaging) : "") +
          ' <small class="muted">' + (cost === null ? "not supplied by this supplier" : "remaining " + remaining + " · indicative wholesale cost " + fmt(cost) + " · " + compare) + "</small></label>" +
          '<label>Quantity to assign <input class="assign-qty" type="number" min="1" max="' + remaining + '" value="' + Math.max(remaining, 1) + '"' + (cost === null || unavailable || remaining < 1 ? " disabled" : "") + '></label></div>';
      }).join("");
    }
    ctl.el.querySelector("#nsr-sup").addEventListener("change", draw); draw();
  }

  function quoteModal(o, srs, snap) {
    var rows = o.lines.map(function (l) {
      var cur = A.byId(snap.products, l.productId), hints = [];
      srs.forEach(function (sr) { if (sr.response) sr.response.lines.forEach(function (rl) { if (rl.productId === l.productId) hints.push("Supplier offer: " + rl.proposedQty + " @ " + fmt(rl.proposedUnitCost)); }); });
      return '<tr data-pid="' + l.productId + '"><td><input type="checkbox" checked aria-label="Include ' + esc(l.name) + '"></td><td>' + esc(l.name) + '<br><small class="muted">' + esc(l.unit) + (cur && cur.price !== l.unitPrice ? " · catalogue now " + fmt(cur.price) : "") + (hints.length ? " · " + esc(hints.join("; ")) : "") +
        '</small></td><td><input type="number" class="q-qty" min="1" value="' + l.qty + '" aria-label="Quantity"></td><td><input type="number" class="q-price" min="0" step="50" value="' + l.unitPrice + '" aria-label="Unit price"></td><td><input type="text" class="q-note" maxlength="120" placeholder="Note (optional)" aria-label="Note"></td></tr>';
    }).join("");
    var ctl = HB.modal({ title: "Prepare final quotation", wide: true, body: '<p class="note">One HomeBasket price per item. Untick items that cannot be supplied. If anything differs from what the customer saw, the customer must approve.</p><div class="table-wrap"><table class="table"><thead><tr><th>Incl.</th><th>Item</th><th>Qty</th><th>Unit price (₦)</th><th>Note</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="field"><label for="q-fee">Delivery fee (₦)</label><input id="q-fee" type="number" min="0" step="50" value="' + (o.deliveryFeeEst === null ? "" : o.deliveryFeeEst) + '"></div><p id="q-preview" class="alert alert-info"></p>',
      actions: [{ label: "Cancel", cls: "btn-outline" }, { label: "Save draft quotation", cls: "btn-primary", onClick: function (c) {
        var lines = [].map.call(c.el.querySelectorAll("tbody tr"), function (tr) { return tr.querySelector("input[type=checkbox]").checked ? { productId: tr.dataset.pid, qty: tr.querySelector(".q-qty").value, unitPrice: tr.querySelector(".q-price").value, note: tr.querySelector(".q-note").value } : null; }).filter(Boolean);
        var feeV = c.el.querySelector("#q-fee").value;
        if (feeV === "") { HB.toast("Enter a delivery fee (use 0 for none).", "error"); return false; }
        return A.act(HB.api.prepareFinalQuotation(o.ref, { lines: lines, deliveryFee: feeV }), "Draft quotation saved.").then(function (r) { return r ? undefined : false; });
      } }] });
    function preview() {
      var total = 0, changed = false;
      ctl.el.querySelectorAll("tbody tr").forEach(function (tr) {
        var l = A.byId(o.lines, tr.dataset.pid, "productId"), on = tr.querySelector("input[type=checkbox]").checked, qty = Number(tr.querySelector(".q-qty").value), pr = Number(tr.querySelector(".q-price").value);
        if (!on) { changed = true; return; } total += qty * pr; if (qty !== l.qty || pr !== l.unitPrice) changed = true;
      });
      var fee = Number(ctl.el.querySelector("#q-fee").value || 0); if (o.deliveryFeeEst === null || fee !== o.deliveryFeeEst) changed = true;
      ctl.el.querySelector("#q-preview").innerHTML = "Quotation total: <strong>" + fmt(total + fee) + "</strong> (customer saw " + fmt(o.totalEst) + "). " + (changed ? "<strong>Differs from what the customer saw, so customer approval is required.</strong>" : "Same as what the customer saw.");
    }
    ctl.el.addEventListener("input", preview); ctl.el.addEventListener("change", preview); preview();
  }

  /* ---------- products ---------- */
  A.sections.products = { label: "Product Catalogue", render: function (root, snap) {
    var rows = snap.products.map(function (p) {
      var sid = snap.preferred[p.id], cost = sid ? A.cost(snap, sid, p.id) : null, cat = HB.getCategory(p.category), sub = HB.getSubcategory(p.subcategory);
      var placement = (cat ? cat.name : "") + (sub ? " · " + sub.name : ' · <strong class="text-danger">Needs subcategory review</strong>');
      var family = p.parentProductId ? A.byId(snap.products, p.parentProductId) : p;
      var identity = [p.brand, p.variantName, p.parentProductId ? (p.duplicateOf ? "Duplicate hidden from customers · " : "Variant of ") + (family ? (family.familyName || family.name) : "unknown product") : p.familyName].filter(Boolean).join(" · ");
      var review = p.catalogueReview ? '<br><small class="text-danger">Review: ' + esc(p.catalogueReview) + "</small>" : "";
      return "<tr" + (p.active ? "" : ' class="row-muted"') + "><td>" + esc(p.emoji) + " <strong>" + esc(p.name) + '</strong><br><small class="muted">' + esc(p.unit) + (identity ? " · " + esc(identity) : "") + " · " + placement + "</small>" + review + "</td><td>" + fmt(p.price) + "</td><td>" + HB.stockBadge(p.stock) + '</td><td class="admin-only">' + (sid ? esc(A.supplierName(snap, sid)) : '<span class="muted">None</span>') + '</td><td class="admin-only">' + (cost !== null ? fmt(cost) : "-") + '</td><td class="admin-only">' + (cost !== null ? Math.round((p.price - cost) / p.price * 100) + "%" : "-") + "</td><td>" + HB.badge(p.active ? "Active" : "Inactive") + '</td><td><button type="button" class="btn btn-ghost btn-sm" data-edit="' + p.id + '">Edit</button> <button type="button" class="btn btn-ghost btn-sm" data-toggle="' + p.id + '">' + (p.active ? "Deactivate" : "Activate") + "</button></td></tr>";
    }).join("");
    root.innerHTML = '<div class="dash-head"><h1>Product Catalogue</h1><button type="button" class="btn btn-primary" id="add-product">Add product</button></div><section class="form-card"><p class="note">Customers see only the selling price. Supplier and margin columns are admin-only. </p>' +
      A.table(["Product", "Selling price", "Availability", "Preferred supplier", "Cost", "Margin", "Status", ""], rows) + "</section>";
    function subcategoryOptions(categoryId, selected, needsReview) {
      return '<option value="" disabled' + (!selected && !needsReview ? " selected" : "") + '>Select a subcategory</option>' +
        '<option value="__review__"' + (needsReview ? " selected" : "") + '>Needs admin review (not listed to customers)</option>' +
        HB.getSubcategoriesForCategory(categoryId).map(function (sub) {
          return '<option value="' + esc(sub.id) + '"' + (sub.id === selected ? " selected" : "") + ">" + esc(sub.name) + "</option>";
        }).join("");
    }
    function form(p) {
      p = p || { name: "", category: "foodstuffs-dry-groceries", subcategory: "", needsSubcategoryReview: false, unit: "", price: "", stock: "in_stock", emoji: "", description: "", active: true };
      var validSubcategory = HB.getSubcategory(p.subcategory);
      var selectedSubcategory = validSubcategory && validSubcategory.category === p.category ? validSubcategory.id : "";
      var optionText = p.id ? HB.getProductOptions(p).map(function (option) { return [option.id, option.label, option.price].join(" | "); }).join("\n") : "";
      function parentOptions(categoryId, subcategoryId, selected) {
        return '<option value="">Standalone product</option>' + snap.products.filter(function (candidate) {
          return !candidate.parentProductId && candidate.id !== p.id && candidate.category === categoryId && candidate.subcategory === subcategoryId;
        }).map(function (candidate) {
          var label = candidate.familyName || candidate.name;
          return '<option value="' + esc(candidate.id) + '"' + (candidate.id === selected ? " selected" : "") + ">" + esc(label) + "</option>";
        }).join("");
      }
      function brandOptions(rootId, selected) {
        return '<option value="">No verified brand</option>' + snap.brands.filter(function (brand) {
          var sameFamilySelection = brand.id === selected && rootId === (p.parentProductId || p.id || "");
          return sameFamilySelection || (brand.active !== false && (brand.productIds || []).indexOf(rootId) > -1);
        }).map(function (brand) {
          return '<option value="' + esc(brand.id) + '"' + (brand.id === selected ? " selected" : "") + (brand.active === false ? " disabled" : "") + ">" + esc(brand.name + (brand.active === false ? " (inactive)" : "")) + "</option>";
        }).join("") + '<option value="__new__"' + (selected === "__new__" ? " selected" : "") + '>Add a new verified brand…</option>';
      }
      var knownBrand = snap.brands.filter(function (brand) {
        return brand.id === p.brandId || brand.name.toLowerCase() === String(p.brand || "").toLowerCase();
      })[0];
      var brandSelection = knownBrand ? knownBrand.id : (p.brand ? "__new__" : "");
      HB.modal({ title: p.id ? "Edit product" : "Add product", body: '<div class="field"><label for="pf-name">Name</label><input id="pf-name" value="' + esc(p.name) + '"></div><div class="field"><label for="pf-cat">Category</label><select id="pf-cat">' + window.HB_CATEGORIES.map(function (c) { return '<option value="' + c.id + '"' + (c.id === p.category ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + '</select></div>' +
        '<div class="field"><label for="pf-subcategory">Subcategory</label><select id="pf-subcategory">' + subcategoryOptions(p.category, selectedSubcategory, !!p.needsSubcategoryReview) + '</select></div>' +
        '<div class="field"><label for="pf-parent">Product family</label><select id="pf-parent">' + parentOptions(p.category, selectedSubcategory, p.parentProductId || "") + '</select><p class="note">Variants must use the same category and subcategory as their parent. Leave standalone unless the products are known to be the same item family.</p><label class="check-row"><input type="checkbox" id="pf-duplicate"' + (p.duplicateOf ? " checked" : "") + (!p.parentProductId ? " disabled" : "") + '> Hide this confirmed duplicate from customer listings (keeps its ID and supplier links)</label></div>' +
        '<div class="field"><label for="pf-family-name">Family name (parent products only)</label><input id="pf-family-name" maxlength="100" value="' + esc(p.familyName || "") + '" placeholder="' + esc(p.name || "Product family") + '"></div>' +
        '<div class="field"><label for="pf-brand">Brand (verified brands only)</label><select id="pf-brand">' + brandOptions(p.parentProductId || p.id || "", brandSelection) + '</select><p class="note">Brands are associated with product families in Brand Management. Adding a new verified name here also associates it with this product family.</p><input id="pf-new-brand" maxlength="80" value="' + esc(brandSelection === "__new__" ? p.brand : "") + '" placeholder="Enter verified brand name"' + (brandSelection === "__new__" ? "" : " hidden") + '></div><div class="field"><label for="pf-variant">Variant name (optional)</label><input id="pf-variant" maxlength="100" value="' + esc(p.variantName || "") + '" placeholder="e.g. Long grain"></div>' +
        '<div class="field"><label for="pf-image">Product image</label><input id="pf-image" type="file" accept="image/jpeg,image/png,image/gif,image/webp"><p class="note">Upload JPG, PNG, GIF or WebP up to 1 MB. The current image is kept unless you choose a replacement.</p></div>' +
        '<div class="field"><label for="pf-unit">Unit (e.g. 25kg bag, carton, pack)</label><input id="pf-unit" value="' + esc(p.unit) + '"></div><div class="field"><label for="pf-price">Selling price (₦)</label><input id="pf-price" type="number" min="1" value="' + esc(p.price) + '"></div>' +
        '<div class="field"><label for="pf-options">Package options (one per line: id | label | selling price)</label><textarea id="pf-options" rows="5">' + esc(optionText) + '</textarea><p class="note">Use the same option IDs when editing labels or prices so saved selections remain linked. Supplier costs stay internal and remain attached to this product variant.</p></div>' +
        '<div class="field"><label for="pf-stock">Availability</label><select id="pf-stock">' + Object.keys(HB.STOCK).map(function (k) { return '<option value="' + k + '"' + (k === p.stock ? " selected" : "") + ">" + HB.STOCK[k][0] + "</option>"; }).join("") + '</select></div>' +
        '<div class="field"><label for="pf-emoji">Placeholder emoji (optional)</label><input id="pf-emoji" maxlength="4" value="' + esc(p.emoji) + '"></div><div class="field"><label for="pf-desc">Description</label><textarea id="pf-desc" rows="2">' + esc(p.description) + '</textarea></div><label class="check-row"><input type="checkbox" id="pf-active"' + (p.active ? " checked" : "") + "> Active (visible to customers)</label>",
        actions: [{ label: "Cancel", cls: "btn-outline" }, { label: "Save product", cls: "btn-primary", onClick: function (c) {
          var g = function (id) { return c.el.querySelector(id); };
          var selected = g("#pf-subcategory").value;
          var file = g("#pf-image").files[0];
          var options = [];
          var invalidOptions = false;
          g("#pf-options").value.split(/\r?\n/).forEach(function (line) {
            if (!line.trim()) return;
            var parts = line.split("|").map(function (part) { return part.trim(); });
            if (parts.length !== 3 || !parts[0] || !parts[1] || !(Number(parts[2]) > 0)) { invalidOptions = true; return; }
            options.push({ id: parts[0], label: parts[1], unit: parts[1], price: Number(parts[2]) });
          });
          if (invalidOptions) {
            HB.toast("Enter each package option as a unique ID, label and price greater than zero.", "error");
            return false;
          }
          if (!options.length) options.push({ id: "default", label: g("#pf-unit").value.trim(), unit: g("#pf-unit").value.trim(), price: Number(g("#pf-price").value) });
          if (file && (["image/jpeg", "image/png", "image/gif", "image/webp"].indexOf(file.type) < 0 || file.size > 1048576)) {
            HB.toast("Choose a JPG, PNG, GIF or WebP image no larger than 1 MB.", "error");
            return false;
          }
          var selectedBrand = g("#pf-brand").value;
          if (selectedBrand === "__new__" && !g("#pf-new-brand").value.trim()) {
            HB.toast("Enter the verified brand name, or choose no verified brand.", "error");
            return false;
          }
          var payload = { id: p.id, name: g("#pf-name").value, category: g("#pf-cat").value, subcategory: selected === "__review__" ? "" : selected, needsSubcategoryReview: selected === "__review__", parentProductId: g("#pf-parent").value, duplicateOf: g("#pf-duplicate").checked ? g("#pf-parent").value : "", familyName: g("#pf-family-name").value, brandId: selectedBrand && selectedBrand !== "__new__" ? selectedBrand : "", newBrand: selectedBrand === "__new__" ? g("#pf-new-brand").value : "", variantName: g("#pf-variant").value, catalogueReview: p.catalogueReview || "", options: options, image: p.image, unit: g("#pf-unit").value, price: g("#pf-price").value, stock: g("#pf-stock").value, emoji: g("#pf-emoji").value, description: g("#pf-desc").value, active: g("#pf-active").checked };
          function save(image) {
            payload.image = image || payload.image;
            return A.act(HB.api.saveProduct(payload), "Product saved.").then(function (r) { return r ? undefined : false; });
          }
          if (!file) return save(payload.image);
          return new Promise(function (resolve) {
            var reader = new FileReader();
            reader.onload = function () {
              if (typeof reader.result !== "string" || !/^data:image\/(?:jpeg|png|gif|webp);base64,/i.test(reader.result)) {
                HB.toast("The selected image could not be read. Choose another image.", "error");
                resolve(false);
                return;
              }
              save(reader.result).then(resolve);
            };
            reader.onerror = function () { HB.toast("The selected image could not be read. Choose another image.", "error"); resolve(false); };
            reader.readAsDataURL(file);
          });
        } }] });
      var dlg = document.querySelector(".modal");
      dlg.querySelector("#pf-cat").addEventListener("change", function () {
        dlg.querySelector("#pf-subcategory").innerHTML = subcategoryOptions(this.value, "", false);
        dlg.querySelector("#pf-parent").innerHTML = parentOptions(this.value, "", "");
        dlg.querySelector("#pf-brand").innerHTML = brandOptions(p.id || "", p.brandId || "");
        dlg.querySelector("#pf-duplicate").checked = false;
        dlg.querySelector("#pf-duplicate").disabled = true;
      });
      dlg.querySelector("#pf-subcategory").addEventListener("change", function () {
        dlg.querySelector("#pf-parent").innerHTML = parentOptions(dlg.querySelector("#pf-cat").value, this.value, "");
        dlg.querySelector("#pf-brand").innerHTML = brandOptions(p.id || "", p.brandId || "");
        dlg.querySelector("#pf-duplicate").checked = false;
        dlg.querySelector("#pf-duplicate").disabled = true;
      });
      dlg.querySelector("#pf-parent").addEventListener("change", function () {
        var duplicate = dlg.querySelector("#pf-duplicate");
        var rootId = this.value || p.id || "";
        var selectedBrand = dlg.querySelector("#pf-brand").value;
        dlg.querySelector("#pf-brand").innerHTML = brandOptions(rootId, selectedBrand);
        if (dlg.querySelector('#pf-brand option[value="' + esc(selectedBrand) + '"]')) dlg.querySelector("#pf-brand").value = selectedBrand;
        dlg.querySelector("#pf-new-brand").hidden = dlg.querySelector("#pf-brand").value !== "__new__";
        duplicate.disabled = !this.value;
        if (duplicate.disabled) duplicate.checked = false;
      });
      dlg.querySelector("#pf-brand").addEventListener("change", function () {
        dlg.querySelector("#pf-new-brand").hidden = this.value !== "__new__";
      });
    }
    root.querySelector("#add-product").addEventListener("click", function () { form(); });
    root.addEventListener("click", function (e) {
      var ed = e.target.closest("[data-edit]"), tg = e.target.closest("[data-toggle]");
      if (ed) form(A.byId(snap.products, ed.dataset.edit));
      if (tg) { var p = A.byId(snap.products, tg.dataset.toggle); HB.confirm((p.active ? "Deactivate " : "Activate ") + esc(p.name) + "? " + (p.active ? "Customers will no longer see it." : "Customers will see it again."), { confirmLabel: p.active ? "Deactivate" : "Activate", danger: p.active }).then(function (ok) { if (ok) { p.active = !p.active; A.act(HB.api.saveProduct(p), "Product updated."); } }); }
    });
  } };

  /* ---------- brand catalogue ---------- */
  A.sections.brands = { label: "Brand Management", render: function (root, snap) {
    var brandRows = (snap.brands || []).map(function (brand) {
      var parents = (brand.productIds || []).map(function (id) {
        var product = A.byId(snap.products, id);
        return product ? (product.familyName || product.name) : id;
      });
      var image = brand.image ? '<img class="brand-admin-thumb" src="' + esc(brand.image) + '" alt="" loading="lazy">' : '<span class="brand-admin-thumb brand-admin-placeholder" aria-hidden="true">' + esc(brand.name.slice(0, 1).toUpperCase()) + "</span>";
      return "<tr" + (brand.active === false ? ' class="row-muted"' : "") + "><td>" + image + " <strong>" + esc(brand.name) + "</strong><br><small class=\"muted\">" + (parents.length ? esc(parents.join(", ")) : "No parent products") + "</small></td>" +
        "<td>" + HB.badge(brand.active === false ? "Inactive" : "Active") + "</td><td><button type=\"button\" class=\"btn btn-ghost btn-sm\" data-brand-edit=\"" + esc(brand.id) + '">Edit</button> <button type="button" class="btn btn-ghost btn-sm" data-brand-toggle="' + esc(brand.id) + '">' + (brand.active === false ? "Reactivate" : "Deactivate") + "</button></td></tr>";
    }).join("");
    root.innerHTML = '<div class="dash-head"><h1>Brand Management</h1><button type="button" class="btn btn-primary" id="add-brand">Add brand</button></div>' +
      '<div class="alert alert-info">Brand records, product associations and uploaded images are stored in this browser session only. The Admin area has no sign-in or shared backend yet.</div>' +
      '<section class="form-card"><p class="note">Associate each verified brand with one or more parent product families. Product variants and their package options, HomeBasket prices and availability remain in the central Product Catalogue.</p>' +
      A.table(["Brand and associated product families", "Status", ""], brandRows, "No brands have been registered. Add verified brand data here; no brands are prefilled from unverified catalogue assumptions.") + "</section>";
    function parentProducts() {
      return snap.products.filter(function (product) {
        var sub = HB.getSubcategory(product.subcategory);
        return !product.parentProductId && !product.duplicateOf && !!HB.getCategory(product.category) && !!sub && sub.category === product.category;
      }).sort(function (a, b) { return (a.familyName || a.name).localeCompare(b.familyName || b.name); });
    }
    function form(brand) {
      var roots = parentProducts();
      var productChoices = roots.map(function (product) {
        var cat = HB.getCategory(product.category), sub = HB.getSubcategory(product.subcategory);
        return '<label class="check-row"><input type="checkbox" data-brand-product value="' + esc(product.id) + '"' + ((brand && (brand.productIds || []).indexOf(product.id) > -1) ? " checked" : "") + '> <span>' + esc(product.familyName || product.name) + ' <small class="muted">· ' + esc(cat.name + " / " + sub.name) + "</small></span></label>";
      }).join("");
      var imageMarkup = brand && brand.image ? '<p class="note">An image is currently assigned to this brand.</p><label class="check-row"><input type="checkbox" id="bf-remove-image"> Remove current image</label>' : "";
      var ctl = HB.modal({ title: brand ? "Edit brand" : "Add brand", body:
        '<div class="field"><label for="bf-name">Brand name</label><input id="bf-name" maxlength="80" value="' + esc(brand ? brand.name : "") + '" autocomplete="off"></div>' +
        '<fieldset class="field"><legend>Parent product families</legend><p class="note">Choose the existing parent products this brand belongs to. Product variants must use one of these families.</p>' + (productChoices || '<p class="muted">No products with verified category and subcategory placement are available.</p>') + "</fieldset>" +
        '<div class="field"><label for="bf-image">Brand image</label><input id="bf-image" type="file" accept="image/jpeg,image/png,image/gif,image/webp"><p class="note">Optional JPG, PNG, GIF or WebP image up to 1 MB. Existing image is kept unless replaced or removed.</p>' + imageMarkup + "</div>" +
        '<label class="check-row"><input type="checkbox" id="bf-active"' + (!brand || brand.active !== false ? " checked" : "") + "> Active (visible to customers when assigned products are active)</label>",
        actions: [{ label: "Cancel", cls: "btn-outline" }, { label: "Save brand", cls: "btn-primary", onClick: function (c) {
          var get = function (selector) { return c.el.querySelector(selector); };
          var name = get("#bf-name").value.trim();
          var productIds = Array.prototype.slice.call(c.el.querySelectorAll("[data-brand-product]:checked")).map(function (input) { return input.value; });
          var file = get("#bf-image").files[0];
          if (!name) { HB.toast("Enter a verified brand name.", "error"); return false; }
          if (!productIds.length) { HB.toast("Associate the brand with at least one parent product.", "error"); return false; }
          if (file && (["image/jpeg", "image/png", "image/gif", "image/webp"].indexOf(file.type) < 0 || file.size > 1048576)) {
            HB.toast("Choose a JPG, PNG, GIF or WebP image no larger than 1 MB.", "error");
            return false;
          }
          var payload = { id: brand && brand.id, name: name, productIds: productIds, active: get("#bf-active").checked,
            image: get("#bf-remove-image") && get("#bf-remove-image").checked ? "" : (brand ? brand.image : "") };
          function save(image) {
            payload.image = image;
            return A.act(HB.api.saveBrand(payload), "Brand saved.").then(function (result) { return result ? undefined : false; });
          }
          if (!file) return save(payload.image);
          return new Promise(function (resolve) {
            var reader = new FileReader();
            reader.onload = function () {
              if (typeof reader.result !== "string" || !/^data:image\/(?:jpeg|png|gif|webp);base64,/i.test(reader.result)) {
                HB.toast("The selected image could not be read. Choose another image.", "error");
                resolve(false);
                return;
              }
              save(reader.result).then(resolve);
            };
            reader.onerror = function () { HB.toast("The selected image could not be read. Choose another image.", "error"); resolve(false); };
            reader.readAsDataURL(file);
          });
        } }] });
      ctl.el.querySelector("#bf-name").focus();
    }
    root.querySelector("#add-brand").addEventListener("click", function () { form(null); });
    root.addEventListener("click", function (event) {
      var edit = event.target.closest("[data-brand-edit]"), toggle = event.target.closest("[data-brand-toggle]");
      if (edit) form(A.byId(snap.brands, edit.dataset.brandEdit));
      if (toggle) {
        var brand = A.byId(snap.brands, toggle.dataset.brandToggle);
        if (!brand) return;
        var active = brand.active === false;
        HB.confirm((active ? "Reactivate " : "Deactivate ") + esc(brand.name) + "?" + (active ? " Its active products will appear to customers again." : " Its products will be hidden from customer listings."), {
          confirmLabel: active ? "Reactivate" : "Deactivate", danger: !active
        }).then(function (ok) {
          if (ok) A.act(HB.api.saveBrand({ id: brand.id, name: brand.name, image: brand.image, active: active, productIds: brand.productIds }), "Brand status updated.");
        });
      }
    });
  } };

  function supplierCoverageLabel(count) {
    if (count === 0) return "No Supplier Linked";
    if (count === 1) return "One Supplier Linked";
    return "Multiple Suppliers Linked";
  }

  A.sections["supplier-products"] = { label: "Supplier Products", render: function (root, snap) {
    var ui = A.ui["supplier-products"] = A.ui["supplier-products"] || { q: "", category: "", availability: "all" };
    var rows = snap.supplierProducts.map(function (sp) {
      var supplier = A.byId(snap.suppliers, sp.supplierId);
      var product = A.byId(snap.products, sp.productId);
      if (!supplier || !product) return null;
      return {
        supplier: supplier,
        product: product,
        category: HB.getCategory(product.category) || { name: product.category },
        cost: Number(sp.cost || 0),
        measurement: product.unit || "Unit",
        packaging: sp.packaging || (product.unit ? "Standard " + product.unit : "Standard pack"),
        capacity: sp.capacity || "Not stated",
        minimumOrder: sp.minimumOrder || "1 unit",
        availability: sp.availability || "available",
        status: sp.availability === "available" ? "Available" : (sp.availability === "low" ? "Limited" : "Unavailable")
      };
    }).filter(Boolean);
    var filtered = rows.filter(function (r) {
      var q = ui.q.trim().toLowerCase();
      var textOk = !q || (r.supplier.name + " " + r.product.name + " " + r.product.id + " " + r.supplier.id).toLowerCase().indexOf(q) > -1;
      var categoryOk = !ui.category || r.product.category === ui.category;
      var availabilityOk = ui.availability === "all" || r.availability === ui.availability;
      return textOk && categoryOk && availabilityOk;
    }).sort(function (a, b) {
      return a.supplier.name.localeCompare(b.supplier.name) || a.product.name.localeCompare(b.product.name);
    });
    var coverage = snap.products.map(function (p) {
      var links = snap.supplierProducts.filter(function (sp) { return sp.productId === p.id; });
      var label = supplierCoverageLabel(links.length);
      return { product: p, category: HB.getCategory(p.category) || { name: p.category }, coverage: label, count: links.length, suppliers: links.map(function (sp) { return A.byId(snap.suppliers, sp.supplierId); }).filter(Boolean) };
    }).sort(function (a, b) {
      return a.product.name.localeCompare(b.product.name);
    });
    var countByLabel = { "No Supplier Linked": coverage.filter(function (c) { return c.count === 0; }).length, "One Supplier Linked": coverage.filter(function (c) { return c.count === 1; }).length, "Multiple Suppliers Linked": coverage.filter(function (c) { return c.count >= 2; }).length };
    var rowsHtml = filtered.map(function (r) {
      return '<tr><td><strong>' + esc(r.supplier.name) + '</strong><br><small class="muted">' + esc(r.supplier.id) + '</small></td><td>' + esc(r.supplier.id) + '</td><td>' + esc(r.product.name) + '<br><small class="muted">' + esc(r.product.id) + '</small></td><td>' + esc(r.category.name) + '</td><td>' + fmt(r.cost) + '</td><td>' + esc(r.measurement) + '</td><td>' + esc(r.packaging) + '</td><td>' + esc(r.capacity) + '</td><td>' + esc(r.minimumOrder) + '</td><td>' + HB.badge(r.status) + '</td><td><button type="button" class="btn btn-ghost btn-sm" data-supplier-product-view="' + r.product.id + '">Linked product</button></td></tr>';
    }).join("");
    var coverageHtml = coverage.map(function (c) {
      var suppliers = c.suppliers.map(function (s) { return '<li><strong>' + esc(s.name) + '</strong> <small class="muted">' + esc(s.id) + '</small></li>'; }).join("") || '<li class="muted">No supplier linked.</li>';
      return '<tr><td><strong>' + esc(c.product.name) + '</strong><br><small class="muted">' + esc(c.product.id) + '</small></td><td>' + esc(c.category.name) + '</td><td>' + c.coverage + '</td><td>' + c.count + '</td><td><ul class="activity">' + suppliers + '</ul></td></tr>';
    }).join("");
    var statusCards = ['No Supplier Linked', 'One Supplier Linked', 'Multiple Suppliers Linked'].map(function (label) {
      return '<div class="stat-card"><p class="stat-label">' + label + '</p><p class="stat-value">' + countByLabel[label] + '</p><p class="stat-note">Products in this coverage group</p></div>';
    }).join("");
    root.innerHTML = '<div class="dash-head"><h1>Supplier Products</h1></div>' +
      '<div class="alert alert-info">Sample/demo supplier records only. The central homebasket product catalogue remains independent from supplier pricing and availability.</div>' +
      '<section class="form-card"><div class="filters"><div class="field"><label for="sp-q">Search</label><input id="sp-q" type="search" value="' + esc(ui.q) + '" placeholder="Supplier or product"></div>' +
      '<div class="field"><label for="sp-cat">Category</label><select id="sp-cat"><option value="">All categories</option>' + window.HB_CATEGORIES.map(function (c) { return '<option value="' + c.id + '"' + (ui.category === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join("") + '</select></div>' +
      '<div class="field"><label for="sp-availability">Availability</label><select id="sp-availability"><option value="all"' + (ui.availability === "all" ? " selected" : "") + '>All</option><option value="available"' + (ui.availability === "available" ? " selected" : "") + '>Available</option><option value="low"' + (ui.availability === "low" ? " selected" : "") + '>Limited</option><option value="unavailable"' + (ui.availability === "unavailable" ? " selected" : "") + '>Unavailable</option></select></div></div>' +
      A.table(["Supplier", "Supplier ID", "Product", "Category", "Wholesale Price", "Measurement", "Packaging", "Capacity", "Minimum Order", "Availability", ""], rowsHtml, "No supplier product records match these filters.") + '</section>' +
      '<section class="form-card"><h2>Coverage overview</h2><div class="stat-grid">' + statusCards + '</div>' + A.table(["Product", "Category", "Coverage", "Suppliers", "Linked suppliers"], coverageHtml, "No product coverage data available.") + '</section>';
    root.querySelector("#sp-q").oninput = function (e) { ui.q = e.target.value; A.sections["supplier-products"].render(root, snap); };
    root.querySelector("#sp-cat").onchange = function (e) { ui.category = e.target.value; A.sections["supplier-products"].render(root, snap); };
    root.querySelector("#sp-availability").onchange = function (e) { ui.availability = e.target.value; A.sections["supplier-products"].render(root, snap); };
    root.onclick = function (e) {
      var productId = e.target.closest("[data-supplier-product-view]"); if (!productId) return;
      var product = A.byId(snap.products, productId.dataset.supplierProductView);
      if (!product) return;
      var linked = snap.supplierProducts.filter(function (sp) { return sp.productId === product.id; }).map(function (sp) {
        var s = A.byId(snap.suppliers, sp.supplierId);
        return '<li><strong>' + esc(s ? s.name : sp.supplierId) + '</strong> <small class="muted">' + esc(s ? s.id : sp.supplierId) + '</small><br>' + HB.badge(sp.availability === "available" ? "Available" : (sp.availability === "low" ? "Limited" : "Unavailable")) + ' · ' + fmt(Number(sp.cost || 0)) + '</li>';
      }).join("") || '<li class="muted">No supplier linked.</li>';
      HB.modal({ title: product.name, wide: true, body: '<p><strong>Product ID:</strong> ' + esc(product.id) + '<br><strong>Category:</strong> ' + esc((HB.getCategory(product.category) || { name: product.category }).name) + '<br><strong>HomeBasket selling price:</strong> ' + fmt(product.price) + '</p><h3>Associated suppliers</h3><ul class="activity">' + linked + '</ul>', actions: [{ label: "Close", cls: "btn-outline" }] });
    };
  } };

  /* ---------- reports ---------- */
  function bars(items, fmtFn) {
    var max = Math.max.apply(null, items.map(function (i) { return i[1]; }).concat([1]));
    return '<ul class="bars">' + items.map(function (i) { return '<li><span class="bar-label">' + esc(i[0]) + '</span><span class="bar"><span style="width:' + Math.round(i[1] / max * 100) + '%"></span></span><span class="bar-val">' + (fmtFn ? fmtFn(i[1]) : i[1]) + "</span></li>"; }).join("") + "</ul>";
  }
  A.sections.reports = { label: "Reports", render: function (root, snap) {
    var live = snap.orders.filter(function (o) { return o.status !== "Cancelled"; });
    var bqs = snap.businessQuotes || [], deliveries = snap.deliveries || [];
    var operational = [
      ["Total quotation requests", bqs.length],
      ["Guest quotation requests", bqs.filter(function (b) { return b.customerType !== "Registered"; }).length],
      ["Registered customer requests", bqs.filter(function (b) { return b.customerType === "Registered"; }).length],
      ["Pending quotations", bqs.filter(function (b) { return ["New Request", "Under Review", "Quotation Prepared", "Awaiting Customer Approval", "Revision Requested"].indexOf(b.status) > -1; }).length],
      ["Approved quotations", bqs.filter(function (b) { return b.status === "Approved"; }).length],
      ["Declined quotations", bqs.filter(function (b) { return b.status === "Declined"; }).length],
      ["Orders awaiting payment", snap.orders.filter(function (o) { return o.paymentStatus === "Payment pending"; }).length],
      ["Paid orders", snap.orders.filter(function (o) { return o.paymentStatus.indexOf("Payment Successful") === 0; }).length],
      ["Orders awaiting sourcing", snap.orders.filter(function (o) { return o.status === "Confirmed"; }).length],
      ["Supplier assignments", snap.sourcing.length],
      ["Orders awaiting delivery", deliveries.filter(function (d) { return !d.cancelled && d.status !== "Delivered"; }).length],
      ["Completed deliveries", deliveries.filter(function (d) { return d.status === "Delivered"; }).length]
    ].map(function (item) { return '<div class="stat-card"><p class="stat-label">' + esc(item[0]) + '</p><p class="stat-value">' + item[1] + "</p></div>"; }).join("");
    var byStatus = HB.ORDER_STAGES.concat(["Cancelled"]).map(function (s) { return [s.replace("Awaiting Availability/Price Confirmation", "Awaiting confirmation"), snap.orders.filter(function (o) { return o.status === s; }).length]; });
    var days = [], i;
    for (i = 6; i >= 0; i--) { var dt = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); days.push([dt.slice(5), live.filter(function (o) { return o.createdAt.slice(0, 10) === dt; }).reduce(function (s, o) { return s + A.orderTotal(o); }, 0)]); }
    var qty = {}; live.forEach(function (o) { o.lines.forEach(function (l) { qty[l.name] = (qty[l.name] || 0) + l.qty; }); });
    var top = Object.keys(qty).map(function (k) { return [k, qty[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 6);
    var gm = 0, rev = 0; live.forEach(function (o) { o.lines.forEach(function (l) { var sid = snap.preferred[l.productId], c = sid ? A.cost(snap, sid, l.productId) : null; if (c !== null) { gm += (l.unitPrice - c) * l.qty; rev += l.unitPrice * l.qty; } }); });
    function count(arr, key, vals) { return vals.map(function (v) { return [v, arr.filter(function (x) { return x[key] === v; }).length]; }); }
    root.innerHTML = '<div class="dash-head"><h1>Reports</h1></div><p class="note">Figures come from records stored in this browser session. They are estimates, not accounting records or shared data.</p><div class="stat-grid">' + operational + '</div><div class="report-grid">' +
      '<section class="form-card"><h2>Orders by status</h2>' + bars(byStatus) + '</section><section class="form-card"><h2>Estimated sales, last 7 days</h2>' + bars(days, fmt) + '</section><section class="form-card"><h2>Top products by quantity</h2>' + (top.length ? bars(top) : "<p class=\"muted\">No data.</p>") + "</section>" +
      '<section class="form-card"><h2>Indicative margin (admin only)</h2><p class="stat-value">' + (rev ? Math.round(gm / rev * 100) + "%" : "-") + '</p><p class="muted">' + fmt(gm) + " on " + fmt(rev) + " of item sales, using each product's preferred supplier cost.</p></section>" +
      '<section class="form-card"><h2>Sourcing requests</h2>' + bars(count(snap.sourcing, "status", HB.SR_STATUSES)) + '</section><section class="form-card"><h2>Deliveries</h2>' + bars(count(snap.deliveries, "status", HB.DELIVERY_STATUSES)) + '</section><section class="form-card"><h2>Supplier notifications</h2>' + bars(["Queued", "Failed", "Awaiting Integration"].map(function (s) { return [s, snap.notifications.filter(function (n) { return n.direction === "outbound" && n.status === s; }).length]; })) + "</section></div>";
  } };

  /* ---------- shell ---------- */
  A.render = function () {
    var root = document.getElementById("admin-root"); if (!root) return;
    var parts = (location.hash || "#overview").slice(1).split("/"), key = A.sections[parts[0]] ? parts[0] : "overview";
    var nav = document.getElementById("admin-nav");
    nav.innerHTML = A.ORDER.filter(function (k) { return A.sections[k]; }).map(function (k) { return '<a href="#' + k + '"' + (k === key ? ' aria-current="page"' : "") + ">" + A.sections[k].label + "</a>"; }).join("");
    var fresh = root.cloneNode(false); root.parentNode.replaceChild(fresh, root);   /* drops old listeners */
    A.sections[key].render(fresh, A.snap, parts.slice(1).join("/"));
  };
  document.addEventListener("DOMContentLoaded", function () {
    if (!document.getElementById("admin-root")) return;
    window.addEventListener("hashchange", function () { if (A.snap) { A.render(); window.scrollTo(0, 0); } });
    A.refresh();
    window.addEventListener("hb:state-change", function () { /* another call already refreshes; this keeps the Reset button working */ });
    document.addEventListener("click", function (e) { if (e.target.id === "reset-records") setTimeout(A.refresh, 300); });
  });
})();
