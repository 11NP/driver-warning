// Dashboard — performance panel with instant touch response
class Dashboard {
  constructor() {
    this.panel  = document.getElementById('dashboard-panel');
    this.isOpen = false;

    this._addTap(document.getElementById('btn-dashboard'),  () => this.toggle());
    this._addTap(document.getElementById('btn-close-dash'), () => this.close());
  }

  // touchend fires ~300ms faster than click on mobile
  _addTap(el, fn) {
    if (!el) return;
    el.addEventListener('touchend', (e) => { e.preventDefault(); fn(); }, { passive: false });
    el.addEventListener('click', fn);
  }

  toggle() { this.isOpen ? this.close() : this.open(); }

  open() {
    this.panel.style.display = 'block';
    // rAF ensures display:block paints before class change triggers animation
    requestAnimationFrame(() => {
      this.panel.classList.remove('hidden');
      this.isOpen = true;
    });
  }

  close() {
    this.panel.classList.add('hidden');
    this.isOpen = false;
    setTimeout(() => { this.panel.style.display = 'none'; }, 300);
  }
}

window.Dashboard = Dashboard;
