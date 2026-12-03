/* HomeBasket — home page: categories + popular products */
(function () {
  "use strict";
  var HB = window.HB;
  document.addEventListener("DOMContentLoaded", function () {
    var cats = document.getElementById("category-grid");
    if (cats) {
      cats.innerHTML = window.HB_CATEGORIES.map(function (c) {
        return '<a class="category-card" href="' + HB.link("shop") + "?category=" + c.id + '" style="--tile:' + c.color + '"><span class="category-image"><img src="' + HB.escapeHtml(c.image || "") + '" alt="' + HB.escapeHtml(c.name + " products") + '" loading="lazy" decoding="async" width="340" height="263"><span class="category-image-fallback" aria-hidden="true">' + HB.escapeHtml(c.emoji) + '</span></span><span class="category-copy"><span class="category-kicker">Shop by category</span><h3>' + HB.escapeHtml(c.name) + "</h3><p>" + HB.escapeHtml(c.blurb) + "</p></span></a>";
      }).join("");
      Array.prototype.forEach.call(cats.querySelectorAll(".category-image img"), function (img) {
        img.addEventListener("error", function () {
          img.hidden = true;
          img.parentNode.classList.add("is-fallback");
        });
      });
    }
    var pop = document.getElementById("popular-grid");
    if (pop) {
      pop.innerHTML = window.HB_FEATURED_IDS.map(HB.getProduct).filter(function (p) { return p && p.active; }).map(HB.productCard).join("");
      HB.bindProductCards(pop);
    }
    var warn = document.getElementById("wa-warning");
    if (warn) warn.hidden = HB.whatsappConfigured();
  });
})();
