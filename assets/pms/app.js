/** Boot helpers for the redesigned application. */
(function (root) {
  'use strict';
  var PMS = root.PMS;
  if (!PMS) return;
  document.getElementById('spriteHost').innerHTML = root.KPUI.sprite();
  var cfg = PMS.data.settings.get();
  var nameEl = document.getElementById('sideStoreName');
  if (nameEl) nameEl.textContent = cfg.store.name || 'Kind Pharmacy';
  PMS.version = '2.0';
})(window);
