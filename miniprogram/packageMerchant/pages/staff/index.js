const staff = require('../../../utils/staff');
const ui = require('../../../utils/ui');

function emptyForm() {
  return {
    name: '',
    phone: '',
    password: '',
    newPassword: '',
    status: 'active'
  };
}

Page({
  data: {
    loading: true,
    error: '',
    items: [],
    showSheet: false,
    editingId: 0,
    saving: false,
    form: emptyForm(),
    formError: ''
  },

  onShow() {
    if (!staff.guard()) return;
    const current = staff.getStaff();
    if (!current || current.role !== 'owner') {
      ui.toast('仅老板可以管理员工账号');
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }
    this.load();
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await staff.get('/api/admin/staff', {}, { silent: true });
      this.setData({ loading: false, items: data.items || [] });
    } catch (e) {
      this.setData({ loading: false, error: (e && e.message) || '员工账号加载失败' });
    }
  },

  onRetry() {
    this.load();
  },

  openCreate() {
    this.setData({ showSheet: true, editingId: 0, form: emptyForm(), formError: '' });
  },

  openEdit(e) {
    const id = Number(e.currentTarget.dataset.id);
    const item = this.data.items.filter((row) => Number(row.id) === id)[0];
    if (!item || item.role === 'owner') return;
    this.setData({
      showSheet: true,
      editingId: id,
      form: {
        name: item.name || '',
        phone: item.phone || '',
        password: '',
        newPassword: '',
        status: item.status === 'disabled' ? 'disabled' : 'active'
      },
      formError: ''
    });
  },

  onClose() {
    if (this.data.saving) return;
    this.setData({ showSheet: false });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [`form.${field}`]: e.detail.value, formError: '' });
  },

  onStatusChange(e) {
    this.setData({ 'form.status': e.detail.value ? 'active' : 'disabled' });
  },

  validate() {
    const form = this.data.form;
    const name = String(form.name || '').trim();
    if (!name) return { error: '请填写员工姓名' };
    if (name.length > 32) return { error: '姓名最多 32 个字符' };
    if (!this.data.editingId) {
      if (!/^1[3-9]\d{9}$/.test(String(form.phone || '').trim())) {
        return { error: '请填写正确的 11 位手机号' };
      }
      if (!/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(String(form.password || ''))) {
        return { error: '初始密码需 8~32 位且包含字母和数字' };
      }
    } else if (form.newPassword && !/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(String(form.newPassword))) {
      return { error: '新密码需 8~32 位且包含字母和数字' };
    }
    return { name };
  },

  async onSave() {
    if (this.data.saving) return;
    const checked = this.validate();
    if (checked.error) {
      this.setData({ formError: checked.error });
      return;
    }
    this.setData({ saving: true, formError: '' });
    try {
      if (this.data.editingId) {
        const payload = { name: checked.name, status: this.data.form.status };
        if (this.data.form.newPassword) payload.newPassword = this.data.form.newPassword;
        await staff.patch(`/api/admin/staff/${this.data.editingId}`, payload, { silent: true });
      } else {
        await staff.post(
          '/api/admin/staff',
          {
            name: checked.name,
            phone: String(this.data.form.phone || '').trim(),
            password: this.data.form.password
          },
          { silent: true },
        );
      }
      this.setData({ saving: false, showSheet: false });
      ui.toast('员工账号已保存', { icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ saving: false, formError: (e && e.message) || '保存失败' });
    }
  },

  async onDisable(e) {
    const id = Number(e.currentTarget.dataset.id);
    const item = this.data.items.filter((row) => Number(row.id) === id)[0];
    if (!item || item.role === 'owner') return;
    const ok = await ui.confirm({
      title: '停用员工账号',
      content: `停用「${item.name || item.phone}」后，该账号需要重新启用才能登录。确定停用吗？`,
      confirmText: '停用',
      confirmColor: '#d9534f'
    });
    if (!ok) return;
    try {
      await staff.del(`/api/admin/staff/${id}`, {}, { silent: true });
      ui.toast('员工账号已停用', { icon: 'success' });
      this.load();
    } catch (err) {
      ui.toast((err && err.message) || '停用失败');
    }
  }
});
