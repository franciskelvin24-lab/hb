/* HomeBasket — shop page: search, filter, sort, loading/empty/error states */
(function () {
  "use strict";
  var HB = window.HB;
  document.addEventListener("DOMContentLoaded", function () {
    var grid = document.getElementById("product-grid"); if (!grid) return;
    var input = document.getElementById("shop-search"), sortSel = document.getElementById("shop-sort"), chips = document.getElementById("category-chips");
    var subGrid = document.getElementById("subcategory-grid");
    var count = document.getElementById("result-count"), empty = document.getElementById("empty-state"), errBox = document.getElementById("error-state");
    var params = new URLSearchParams(window.location.search), products = [];
    var requestedCategory = params.get("category"), requestedSubcategory = params.get("subcategory");
    var categoryId = HB.getCategory(requestedCategory) ? requestedCategory : "all";
    var requestedSub = HB.getSubcategory(requestedSubcategory);
    var assetRoot = document.body.dataset.root || "";
    var state = {
      q: (params.get("q") || "").trim(),
      cat: categoryId,
      subcat: requestedSub && requestedSub.category === categoryId ? requestedSub.id : "all",
      sort: ["name-asc", "name-desc", "price-asc", "price-desc"].indexOf(params.get("sort")) > -1 ? params.get("sort") : "name-asc"
    };

    chips.innerHTML = [{ id: "all", name: "All products" }].concat(window.HB_CATEGORIES).map(function (c) {
      return '<option value="' + HB.escapeHtml(c.id) + '"' + (state.cat === c.id ? ' selected' : '') + '>' + HB.escapeHtml(c.name) + '</option>';
    }).join("");
    chips.value = state.cat;

    function productCountFor(subcategoryId) {
      var assigned = products.filter(function (p) {
        return p.active && p.category === state.cat && p.subcategory === subcategoryId && HB.productSubcategory(p) === subcategoryId;
      });
      return HB.getProductFamilyGroups(assigned).length;
    }

    function renderSubcategories() {
      if (!subGrid) return;
      if (state.cat === "all" || state.subcat !== "all") {
        subGrid.hidden = true; subGrid.innerHTML = ""; return;
      }
      var cats = HB.getSubcategoriesForCategory(state.cat);
      if (!cats.length) {
        subGrid.hidden = true; subGrid.innerHTML = ""; return;
      }
      var active = state.subcat && HB.getSubcategory(state.subcat) && HB.getSubcategory(state.subcat).category === state.cat ? state.subcat : "all";
      if (active !== state.subcat) state.subcat = "all";
      subGrid.innerHTML = cats.map(function (sub) {
        var href = window.location.pathname + "?category=" + encodeURIComponent(state.cat) + "&subcategory=" + encodeURIComponent(sub.id);
        var image = HB.subcategoryCoverImage ? HB.subcategoryCoverImage(state.cat, sub.id) : (sub.image || "assets/images/hero-photo.jpg");
        if (!/^(?:[a-z][a-z0-9+.-]*:|\/|data:)/i.test(image)) image = assetRoot + image;
        var productCount = productCountFor(sub.id);
        return '<a class="subcategory-card' + (sub.id === active ? ' active' : '') + '" href="' + href + '"><div class="subcategory-image"><img src="' + HB.escapeHtml(image) + '" alt="' + HB.escapeHtml(sub.name) + '" loading="lazy"></div><div class="subcategory-body"><span class="subcategory-kicker">' + HB.escapeHtml(HB.getCategory(state.cat).name) + '</span><h3>' + HB.escapeHtml(sub.name) + '</h3><p>' + HB.escapeHtml(sub.description || "Browse the product range.") + '</p><span class="subcategory-count">' + productCount + (productCount === 1 ? ' active product' : ' active products') + '</span><span class="subcategory-link">View Products <span aria-hidden="true">→</span></span></div></a>';
      }).join("");
      subGrid.hidden = false;
    }

    function renderContext() {
      var context = document.getElementById("shop-context");
      if (!context) return;
      if (state.cat === "all") {
        context.innerHTML = "";
      } else if (state.subcat !== "all") {
        var sub = HB.getSubcategory(state.subcat), category = HB.getCategory(state.cat);
        context.innerHTML = '<div class="catalog-context"><div><p class="subcategory-kicker">' + HB.escapeHtml(category.name) + '</p><h2>' + HB.escapeHtml(sub.name) + '</h2></div><a class="btn btn-outline btn-sm" href="' + window.location.pathname + '?category=' + encodeURIComponent(state.cat) + '">← All ' + HB.escapeHtml(category.name) + ' subcategories</a></div>';
      } else {
        var selectedCategory = HB.getCategory(state.cat);
        context.innerHTML = '<div class="catalog-context"><div><h2>' + HB.escapeHtml(selectedCategory.name) + '</h2><p>Select a subcategory to see its products.</p></div><a class="btn btn-outline btn-sm" href="' + window.location.pathname + '">Browse all products</a></div>';
      }
    }

    function filtered() {
      var q = state.q.toLowerCase();
      var matching = products.filter(function (p) {
        var assignedSubcategory = HB.productSubcategory(p);
        if (!assignedSubcategory) return false;
        if (state.cat !== "all" && p.category !== state.cat) return false;
        if (state.cat !== "all" && state.subcat === "all") return false;
        if (state.subcat !== "all" && (p.category !== state.cat || p.subcategory !== state.subcat || assignedSubcategory !== state.subcat)) return false;
        if (!q) return true;
        var cat = HB.getCategory(p.category);
        var root = HB.getProduct(HB.productFamilyRootId(p));
        return (p.name + " " + p.description + " " + p.unit + " " + (p.brand || "") + " " + (p.variantName || "") + " " +
          (root && root.familyName || "") + " " + (cat ? cat.name : "")).toLowerCase().indexOf(q) > -1;
      });
      var matchingIds = {};
      matching.forEach(function (product) { matchingIds[product.id] = true; });
      var list = HB.getProductFamilyGroups(products.filter(function (product) {
        return product.active && HB.productSubcategory(product) && (state.cat === "all" || product.category === state.cat) &&
          (state.subcat === "all" || (product.category === state.cat && product.subcategory === state.subcat && HB.productSubcategory(product) === state.subcat));
      })).filter(function (family) {
        return family.members.some(function (member) { return matchingIds[member.id]; });
      });
      function familyPrice(family) {
        return Math.min.apply(null, family.members.map(function (member) {
          return Math.min.apply(null, HB.getProductOptions(member).map(function (option) { return option.price; }));
        }));
      }
      list.sort(function (a, b) {
        var aPrice = familyPrice(a), bPrice = familyPrice(b);
        if (state.sort === "name-desc") return b.name.localeCompare(a.name);
        if (state.sort === "price-asc") return aPrice - bPrice;
        if (state.sort === "price-desc") return bPrice - aPrice;
        return a.name.localeCompare(b.name) || aPrice - bPrice;
      });
      return list;
    }
    function render() {
      renderSubcategories();
      renderContext();
      var list = filtered();
      grid.innerHTML = list.map(HB.productCard).join("");
      var showListing = state.cat === "all" || state.subcat !== "all";
      grid.hidden = !showListing || !list.length;
      empty.hidden = !showListing || list.length > 0;
      count.textContent = showListing ? list.length + (list.length === 1 ? " product" : " products") : "";
      var emptyTitle = empty.querySelector("h2"), emptyMessage = empty.querySelector("p");
      if (state.subcat !== "all") {
        var selectedSubcategory = HB.getSubcategory(state.subcat);
        emptyTitle.textContent = state.q ? "No matching products found" : "No products available yet";
        emptyMessage.textContent = state.q ? "No products in " + selectedSubcategory.name + " match your search. Try another search or clear the filters." : "There are no active products assigned to " + selectedSubcategory.name + " yet.";
      } else {
        emptyTitle.textContent = "No products found";
        emptyMessage.textContent = "Try a different spelling or clear your filters. Can't find an item? Ask us on WhatsApp.";
      }
      if (chips) chips.value = state.cat;
      input.value = state.q; sortSel.value = state.sort;
      var p = new URLSearchParams();
      if (state.q) p.set("q", state.q); if (state.cat !== "all") p.set("category", state.cat); if (state.subcat !== "all") p.set("subcategory", state.subcat); if (state.sort !== "name-asc") p.set("sort", state.sort);
      try { history.replaceState(null, "", window.location.pathname + (p.toString() ? "?" + p : "")); } catch (e) {}
    }
    function load() {
      errBox.hidden = true; empty.hidden = true; count.textContent = "Loading products…";
      grid.hidden = false; grid.innerHTML = new Array(8).join('<div class="product-card skeleton" aria-hidden="true"></div>');
      HB.data.products.list().then(function (list) { products = list; render(); var pid = params.get("product"); if (pid && HB.getProduct(pid)) HB.showProductDetails(pid); }, function (e) {
        grid.hidden = true; count.textContent = ""; errBox.hidden = false; errBox.querySelector("p").textContent = HB.errMsg(e);
      });
    }
    var timer;
    input.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { state.q = input.value.trim(); render(); }, 150); });
    document.getElementById("shop-search-form").addEventListener("submit", function (e) { e.preventDefault(); state.q = input.value.trim(); render(); });
    sortSel.addEventListener("change", function () { state.sort = sortSel.value; render(); });
    chips.addEventListener("change", function () { state.cat = chips.value || "all"; state.subcat = "all"; render(); });
    document.getElementById("clear-filters").addEventListener("click", function () { state.q = ""; state.cat = "all"; state.subcat = "all"; state.sort = "name-asc"; render(); input.focus(); });
    document.getElementById("retry-load").addEventListener("click", load);
    HB.bindProductCards(grid);
    load();
  });
})();
