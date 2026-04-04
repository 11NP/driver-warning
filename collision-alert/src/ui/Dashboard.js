// Dashboard — performance panel controls
class Dashboard {
  constructor() {
    this.panel = document.getElementById('dashboard-panel');
    this.isOpen = false;

    document.getElementById('btn-dashboard').addEventListener('click', () => this.toggle());
    document.getElementById('btn-close-dash').addEventListener('click', () => this.close());
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }

  open() {
    this.panel.classList.remove('hidden');
    this.isOpen = true;
  }

  close() {
    this.panel.classList.add('hidden');
    this.isOpen = false;
  }
}

window.Dashboard = Dashboard;
