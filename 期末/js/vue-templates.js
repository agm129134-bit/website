// 自動產生，請勿手改，改 vue-templates/*.html 後執行 node scripts/build-vue-templates.js
window.WL_VUE_RENDER = window.WL_VUE_RENDER || {};

window.WL_VUE_RENDER.learn = (function (Vue) {
const { createElementVNode: _createElementVNode, createTextVNode: _createTextVNode, toDisplayString: _toDisplayString, openBlock: _openBlock, createElementBlock: _createElementBlock, createCommentVNode: _createCommentVNode, normalizeClass: _normalizeClass, renderList: _renderList, Fragment: _Fragment, withModifiers: _withModifiers, vModelText: _vModelText, withDirectives: _withDirectives, vModelCheckbox: _vModelCheckbox, createStaticVNode: _createStaticVNode } = Vue

const _hoisted_1 = { class: "wl-p3d-nav" }
const _hoisted_2 = { class: "container-fluid d-flex flex-wrap align-items-center justify-content-between gap-2" }
const _hoisted_3 = { class: "d-flex align-items-center gap-2" }
const _hoisted_4 = {
  key: 0,
  class: "small text-muted"
}
const _hoisted_5 = {
  key: 1,
  href: "login.html",
  class: "btn btn-sm btn-outline-primary"
}
const _hoisted_6 = ["onClick", "aria-label"]
const _hoisted_7 = {
  key: 0,
  class: "container-fluid px-3 pt-3 wl-max-w-1480"
}
const _hoisted_8 = { class: "alert alert-info d-flex flex-wrap align-items-center justify-content-between gap-2 mb-0" }
const _hoisted_9 = { class: "ms-2 small" }
const _hoisted_10 = { class: "d-flex gap-2" }
const _hoisted_11 = ["disabled", "onClick"]
const _hoisted_12 = ["onClick"]
const _hoisted_13 = {
  key: 1,
  class: "container-fluid px-3 pt-3 wl-max-w-1480"
}
const _hoisted_14 = ["onClick"]
const _hoisted_15 = { class: "wl-learn-layout" }
const _hoisted_16 = {
  class: "wl-learn-sidebar",
  "aria-label": "內容包清單"
}
const _hoisted_17 = { class: "wl-learn-group-title" }
const _hoisted_18 = { class: "badge text-bg-secondary" }
const _hoisted_19 = {
  key: 0,
  class: "small text-muted py-2"
}
const _hoisted_20 = {
  key: 1,
  class: "small text-muted py-1"
}
const _hoisted_21 = ["onClick"]
const _hoisted_22 = ["checked", "aria-label", "onClick", "onChange"]
const _hoisted_23 = { class: "wl-learn-pack-name" }
const _hoisted_24 = { class: "badge wl-p3d-count-badge" }
const _hoisted_25 = {
  key: 2,
  class: "small text-muted mt-1"
}
const _hoisted_26 = { class: "wl-learn-group-title" }
const _hoisted_27 = { class: "badge text-bg-secondary" }
const _hoisted_28 = {
  key: 0,
  class: "small text-muted py-1"
}
const _hoisted_29 = { class: "d-grid gap-2 mb-2" }
const _hoisted_30 = ["onClick"]
const _hoisted_31 = { class: "d-flex gap-2" }
const _hoisted_32 = ["onClick"]
const _hoisted_33 = ["onClick"]
const _hoisted_34 = {
  key: 0,
  class: "small text-muted py-1"
}
const _hoisted_35 = ["onClick"]
const _hoisted_36 = { class: "wl-learn-pack-name" }
const _hoisted_37 = { class: "badge wl-p3d-count-badge" }
const _hoisted_38 = ["onClick"]
const _hoisted_39 = {
  class: "wl-learn-main",
  "aria-label": "內容包詳細內容"
}
const _hoisted_40 = { class: "d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3" }
const _hoisted_41 = { class: "d-flex flex-wrap gap-2" }
const _hoisted_42 = ["onClick"]
const _hoisted_43 = ["disabled", "onClick"]
const _hoisted_44 = {
  key: 0,
  class: "mb-4"
}
const _hoisted_45 = { class: "d-flex justify-content-between align-items-center mb-1" }
const _hoisted_46 = { class: "d-flex gap-2" }
const _hoisted_47 = ["onClick"]
const _hoisted_48 = ["onClick"]
const _hoisted_49 = ["onClick"]
const _hoisted_50 = { class: "wl-learn-code-box" }
const _hoisted_51 = { class: "d-flex flex-wrap gap-2 mb-3" }
const _hoisted_52 = ["onClick"]
const _hoisted_53 = {
  key: 1,
  class: "border rounded-3 p-3"
}
const _hoisted_54 = { class: "row g-2 mb-3" }
const _hoisted_55 = { class: "col-md-4" }
const _hoisted_56 = ["onUpdate:modelValue", "disabled"]
const _hoisted_57 = { class: "col-md-4" }
const _hoisted_58 = ["onUpdate:modelValue"]
const _hoisted_59 = { class: "col-md-4" }
const _hoisted_60 = ["onUpdate:modelValue"]
const _hoisted_61 = { class: "d-flex justify-content-between align-items-center mb-2" }
const _hoisted_62 = { class: "small" }
const _hoisted_63 = ["onClick"]
const _hoisted_64 = { class: "col-md-4" }
const _hoisted_65 = ["onUpdate:modelValue"]
const _hoisted_66 = { class: "col-md-6" }
const _hoisted_67 = ["onUpdate:modelValue"]
const _hoisted_68 = { class: "col-md-2 d-flex gap-1" }
const _hoisted_69 = ["onClick"]
const _hoisted_70 = { class: "mt-3 d-flex justify-content-end" }
const _hoisted_71 = ["disabled", "onClick"]
const _hoisted_72 = { class: "d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3" }
const _hoisted_73 = { class: "d-flex align-items-center gap-2 flex-wrap" }
const _hoisted_74 = { class: "h5 fw-bold mb-0" }
const _hoisted_75 = {
  key: 0,
  class: "badge text-bg-info"
}
const _hoisted_76 = {
  key: 1,
  class: "badge text-bg-primary"
}
const _hoisted_77 = {
  key: 2,
  class: "badge text-bg-success"
}
const _hoisted_78 = { class: "small text-muted" }
const _hoisted_79 = {
  key: 0,
  class: "small text-muted mt-1 mb-0"
}
const _hoisted_80 = {
  key: 0,
  class: "d-flex flex-wrap gap-2"
}
const _hoisted_81 = ["onClick"]
const _hoisted_82 = ["onClick"]
const _hoisted_83 = ["onClick"]
const _hoisted_84 = ["onClick"]
const _hoisted_85 = ["onClick"]
const _hoisted_86 = ["onClick"]
const _hoisted_87 = { class: "mb-3" }
const _hoisted_88 = ["onUpdate:modelValue"]
const _hoisted_89 = {
  key: 0,
  class: "text-center py-5 text-muted"
}
const _hoisted_90 = {
  key: 1,
  class: "wl-learn-items-grid"
}
const _hoisted_91 = { class: "d-flex justify-content-between align-items-start gap-2" }
const _hoisted_92 = { class: "wl-learn-item-title" }
const _hoisted_93 = { class: "badge text-bg-secondary flex-shrink-0" }
const _hoisted_94 = ["title"]
const _hoisted_95 = { class: "d-flex gap-2 mt-auto pt-2" }
const _hoisted_96 = ["onClick"]
const _hoisted_97 = ["href"]
const _hoisted_98 = {
  key: 2,
  class: "text-center py-5 text-muted"
}
const _hoisted_99 = {
  class: "modal fade",
  id: "packEditorModal",
  tabindex: "-1",
  "aria-hidden": "true"
}
const _hoisted_100 = { class: "modal-dialog modal-lg modal-dialog-scrollable" }
const _hoisted_101 = { class: "modal-content" }
const _hoisted_102 = { class: "modal-header" }
const _hoisted_103 = { class: "modal-title" }
const _hoisted_104 = { class: "modal-body" }
const _hoisted_105 = { class: "mb-3" }
const _hoisted_106 = ["onUpdate:modelValue"]
const _hoisted_107 = { class: "mb-3" }
const _hoisted_108 = ["onUpdate:modelValue"]
const _hoisted_109 = { class: "d-flex justify-content-between align-items-center mb-2" }
const _hoisted_110 = { class: "small" }
const _hoisted_111 = ["onClick"]
const _hoisted_112 = { class: "col-md-4" }
const _hoisted_113 = ["onUpdate:modelValue"]
const _hoisted_114 = { class: "col-md-6" }
const _hoisted_115 = ["onUpdate:modelValue"]
const _hoisted_116 = { class: "col-md-2" }
const _hoisted_117 = ["onClick"]
const _hoisted_118 = { class: "modal-footer" }
const _hoisted_119 = ["disabled", "onClick"]
const _hoisted_120 = {
  class: "modal fade",
  id: "bookmarkPickerModal",
  tabindex: "-1",
  "aria-hidden": "true"
}
const _hoisted_121 = { class: "modal-dialog modal-lg modal-dialog-scrollable" }
const _hoisted_122 = { class: "modal-content" }
const _hoisted_123 = { class: "modal-header" }
const _hoisted_124 = { class: "modal-title" }
const _hoisted_125 = { class: "modal-body" }
const _hoisted_126 = {
  key: 0,
  class: "mb-3"
}
const _hoisted_127 = ["onUpdate:modelValue"]
const _hoisted_128 = { class: "mb-2" }
const _hoisted_129 = ["onUpdate:modelValue"]
const _hoisted_130 = {
  key: 1,
  class: "text-muted small py-3"
}
const _hoisted_131 = {
  key: 2,
  class: "list-group wl-max-h-360-scroll"
}
const _hoisted_132 = ["value", "onUpdate:modelValue"]
const _hoisted_133 = { class: "min-w-0 flex-fill" }
const _hoisted_134 = { class: "fw-semibold small text-truncate" }
const _hoisted_135 = { class: "text-muted text-truncate wl-fs-075" }
const _hoisted_136 = { class: "modal-footer" }
const _hoisted_137 = { class: "me-auto small text-muted" }
const _hoisted_138 = ["disabled", "onClick"]
const _hoisted_139 = {
  class: "modal fade",
  id: "packImportModal",
  tabindex: "-1",
  "aria-hidden": "true"
}
const _hoisted_140 = { class: "modal-dialog" }
const _hoisted_141 = { class: "modal-content" }
const _hoisted_142 = { class: "modal-body" }
const _hoisted_143 = { class: "mb-3" }
const _hoisted_144 = { class: "input-group input-group-sm" }
const _hoisted_145 = ["onUpdate:modelValue"]
const _hoisted_146 = ["disabled", "onClick"]
const _hoisted_147 = ["onChange"]
const _hoisted_148 = {
  class: "modal fade",
  id: "packShareModal",
  tabindex: "-1",
  "aria-hidden": "true"
}
const _hoisted_149 = { class: "modal-dialog" }
const _hoisted_150 = {
  key: 0,
  class: "modal-content"
}
const _hoisted_151 = { class: "modal-header" }
const _hoisted_152 = { class: "modal-title" }
const _hoisted_153 = { class: "modal-body" }
const _hoisted_154 = { class: "form-check form-switch mb-3" }
const _hoisted_155 = ["checked", "disabled", "onChange"]
const _hoisted_156 = { key: 0 }
const _hoisted_157 = { class: "input-group input-group-sm mb-2" }
const _hoisted_158 = ["value"]
const _hoisted_159 = ["onClick"]
const _hoisted_160 = {
  key: 0,
  class: "wl-share-local-warn",
  role: "note"
}
const _hoisted_161 = { class: "input-group input-group-sm mb-3" }
const _hoisted_162 = ["value"]
const _hoisted_163 = ["onClick"]
const _hoisted_164 = ["disabled", "onClick"]
const _hoisted_165 = {
  key: 1,
  class: "small text-muted mb-0"
}

return function render(_ctx, _cache) {
  return (_openBlock(), _createElementBlock(_Fragment, null, [
    _createElementVNode("nav", _hoisted_1, [
      _createElementVNode("div", _hoisted_2, [
        _cache[1] || (_cache[1] = _createStaticVNode("<div class=\"d-flex align-items-center gap-3\"><a href=\"index.html\" class=\"wl-p3d-brand\"><i class=\"bi bi-mortarboard-fill\" aria-hidden=\"true\"></i><span>Web Library 學習站</span></a><div class=\"d-flex align-items-center gap-2\"><a href=\"index.html\" class=\"btn btn-sm btn-outline-secondary\"><i class=\"bi bi-bookshelf me-1\" aria-hidden=\"true\"></i>回主頁 </a><a href=\"acg.html\" class=\"btn btn-sm btn-outline-secondary\"><i class=\"bi bi-collection-play me-1\" aria-hidden=\"true\"></i>ACG 專區 </a></div></div>", 1)),
        _createElementVNode("div", _hoisted_3, [
          (_ctx.isLoggedIn)
            ? (_openBlock(), _createElementBlock("span", _hoisted_4, [
                _cache[0] || (_cache[0] = _createElementVNode("i", {
                  class: "bi bi-person-check me-1",
                  "aria-hidden": "true"
                }, null, -1 /* CACHED */)),
                _createTextVNode(_toDisplayString(_ctx.currentUsername), 1 /* TEXT */)
              ]))
            : (_openBlock(), _createElementBlock("a", _hoisted_5, "登入帳號")),
          _createElementVNode("button", {
            type: "button",
            class: "btn btn-sm btn-outline-secondary",
            onClick: _ctx.toggleTheme,
            "aria-label": _ctx.isDark ? '切換淺色模式' : '切換深色模式'
          }, [
            _createElementVNode("i", {
              class: _normalizeClass(_ctx.isDark ? 'bi bi-sun-fill' : 'bi bi-moon-stars-fill'),
              "aria-hidden": "true"
            }, null, 2 /* CLASS */)
          ], 8 /* PROPS */, _hoisted_6)
        ])
      ])
    ]),
    (_ctx.sharedPreview)
      ? (_openBlock(), _createElementBlock("div", _hoisted_7, [
          _createElementVNode("div", _hoisted_8, [
            _createElementVNode("div", null, [
              _createElementVNode("strong", null, [
                _cache[2] || (_cache[2] = _createElementVNode("i", {
                  class: "bi bi-share me-1",
                  "aria-hidden": "true"
                }, null, -1 /* CACHED */)),
                _createTextVNode("正在檢視公開分享包：" + _toDisplayString(_ctx.sharedPreview.name), 1 /* TEXT */)
              ]),
              _createElementVNode("span", _hoisted_9, "（共 " + _toDisplayString((_ctx.sharedPreview.items || []).length) + " 筆，v" + _toDisplayString(_ctx.sharedPreview.version || 1) + "）", 1 /* TEXT */)
            ]),
            _createElementVNode("div", _hoisted_10, [
              (_ctx.isLoggedIn)
                ? (_openBlock(), _createElementBlock("button", {
                    key: 0,
                    type: "button",
                    class: "btn btn-sm btn-primary",
                    disabled: _ctx.busy,
                    onClick: _ctx.importSharedPreview
                  }, [...(_cache[3] || (_cache[3] = [
                    _createElementVNode("i", {
                      class: "bi bi-download me-1",
                      "aria-hidden": "true"
                    }, null, -1 /* CACHED */),
                    _createTextVNode("複製到我的內容包 ", -1 /* CACHED */)
                  ]))], 8 /* PROPS */, _hoisted_11))
                : _createCommentVNode("v-if", true),
              _createElementVNode("button", {
                type: "button",
                class: "btn btn-sm btn-outline-secondary",
                onClick: _ctx.closeSharedPreview
              }, "關閉預覽", 8 /* PROPS */, _hoisted_12)
            ])
          ])
        ]))
      : _createCommentVNode("v-if", true),
    (_ctx.notice)
      ? (_openBlock(), _createElementBlock("div", _hoisted_13, [
          _createElementVNode("div", {
            class: _normalizeClass(['alert', 'mb-0', 'py-2', 'd-flex', 'justify-content-between', 'align-items-center', _ctx.notice.type === 'error' ? 'alert-danger' : 'alert-success']),
            role: "status"
          }, [
            _createElementVNode("span", null, _toDisplayString(_ctx.notice.text), 1 /* TEXT */),
            _createElementVNode("button", {
              type: "button",
              class: "btn-close btn-sm",
              "aria-label": "關閉訊息",
              onClick: $event => (_ctx.notice = null)
            }, null, 8 /* PROPS */, _hoisted_14)
          ], 2 /* CLASS */)
        ]))
      : _createCommentVNode("v-if", true),
    _createElementVNode("main", _hoisted_15, [
      _createElementVNode("aside", _hoisted_16, [
        _createElementVNode("div", null, [
          _createElementVNode("div", _hoisted_17, [
            _cache[4] || (_cache[4] = _createElementVNode("span", null, [
              _createElementVNode("i", {
                class: "bi bi-stars me-1",
                "aria-hidden": "true"
              }),
              _createTextVNode("預設包（系統提供）")
            ], -1 /* CACHED */)),
            _createElementVNode("span", _hoisted_18, _toDisplayString(_ctx.systemPacks.length), 1 /* TEXT */)
          ]),
          (_ctx.loading)
            ? (_openBlock(), _createElementBlock("div", _hoisted_19, "載入中…"))
            : (_ctx.systemPacks.length === 0)
              ? (_openBlock(), _createElementBlock("div", _hoisted_20, "目前沒有預設包"))
              : _createCommentVNode("v-if", true),
          (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.systemPacks, (p) => {
            return (_openBlock(), _createElementBlock("div", {
              key: p.id,
              class: _normalizeClass(['wl-learn-pack-row', _ctx.activeMode === 'pack' && _ctx.activePack && _ctx.activePack.id === p.id ? 'is-active' : '']),
              onClick: $event => (_ctx.selectPack(p))
            }, [
              (_ctx.isLoggedIn)
                ? (_openBlock(), _createElementBlock("input", {
                    key: 0,
                    type: "checkbox",
                    class: "form-check-input mt-0",
                    checked: !!p.enabled,
                    "aria-label": '啟用或停用預設包 ' + p.name,
                    onClick: _withModifiers(() => {}, ["stop"]),
                    onChange: $event => (_ctx.toggleSystemPack(p, $event.target.checked))
                  }, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_22))
                : _createCommentVNode("v-if", true),
              _createElementVNode("span", _hoisted_23, _toDisplayString(p.name), 1 /* TEXT */),
              _createElementVNode("span", _hoisted_24, _toDisplayString((p.items || []).length), 1 /* TEXT */)
            ], 10 /* CLASS, PROPS */, _hoisted_21))
          }), 128 /* KEYED_FRAGMENT */)),
          (!_ctx.isLoggedIn)
            ? (_openBlock(), _createElementBlock("div", _hoisted_25, "登入後可開關要啟用的預設包。"))
            : _createCommentVNode("v-if", true)
        ]),
        _cache[12] || (_cache[12] = _createElementVNode("hr", { class: "my-0" }, null, -1 /* CACHED */)),
        _createElementVNode("div", null, [
          _createElementVNode("div", _hoisted_26, [
            _cache[5] || (_cache[5] = _createElementVNode("span", null, [
              _createElementVNode("i", {
                class: "bi bi-collection me-1",
                "aria-hidden": "true"
              }),
              _createTextVNode("我的內容包")
            ], -1 /* CACHED */)),
            _createElementVNode("span", _hoisted_27, _toDisplayString(_ctx.myPacks.length), 1 /* TEXT */)
          ]),
          (!_ctx.isLoggedIn)
            ? (_openBlock(), _createElementBlock("div", _hoisted_28, "登入後可建立、編輯、匯入與分享內容包。"))
            : (_openBlock(), _createElementBlock(_Fragment, { key: 1 }, [
                _createElementVNode("div", _hoisted_29, [
                  _createElementVNode("button", {
                    type: "button",
                    class: "btn btn-sm btn-primary",
                    onClick: $event => (_ctx.openEditorModal(null))
                  }, [...(_cache[6] || (_cache[6] = [
                    _createElementVNode("i", {
                      class: "bi bi-plus-lg me-1",
                      "aria-hidden": "true"
                    }, null, -1 /* CACHED */),
                    _createTextVNode("新增內容包 ", -1 /* CACHED */)
                  ]))], 8 /* PROPS */, _hoisted_30),
                  _createElementVNode("div", _hoisted_31, [
                    _createElementVNode("button", {
                      type: "button",
                      class: "btn btn-sm btn-outline-secondary flex-fill",
                      onClick: $event => (_ctx.openBookmarkPickerModal(null))
                    }, [...(_cache[7] || (_cache[7] = [
                      _createElementVNode("i", {
                        class: "bi bi-bookmarks me-1",
                        "aria-hidden": "true"
                      }, null, -1 /* CACHED */),
                      _createTextVNode("從書籤建包 ", -1 /* CACHED */)
                    ]))], 8 /* PROPS */, _hoisted_32),
                    _createElementVNode("button", {
                      type: "button",
                      class: "btn btn-sm btn-outline-secondary flex-fill",
                      onClick: _ctx.openImportModal
                    }, [...(_cache[8] || (_cache[8] = [
                      _createElementVNode("i", {
                        class: "bi bi-box-arrow-in-down me-1",
                        "aria-hidden": "true"
                      }, null, -1 /* CACHED */),
                      _createTextVNode("匯入 ", -1 /* CACHED */)
                    ]))], 8 /* PROPS */, _hoisted_33)
                  ])
                ]),
                (_ctx.myPacks.length === 0)
                  ? (_openBlock(), _createElementBlock("div", _hoisted_34, "尚未建立任何內容包。"))
                  : _createCommentVNode("v-if", true),
                (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.myPacks, (p) => {
                  return (_openBlock(), _createElementBlock("div", {
                    key: p.id,
                    class: _normalizeClass(['wl-learn-pack-row', _ctx.activeMode === 'pack' && _ctx.activePack && _ctx.activePack.id === p.id ? 'is-active' : '']),
                    onClick: $event => (_ctx.selectPack(p))
                  }, [
                    _createElementVNode("i", {
                      class: _normalizeClass(p.visibility === 'public' ? 'bi bi-globe2 text-success' : 'bi bi-lock text-muted'),
                      "aria-hidden": "true"
                    }, null, 2 /* CLASS */),
                    _createElementVNode("span", _hoisted_36, _toDisplayString(p.name), 1 /* TEXT */),
                    _createElementVNode("span", _hoisted_37, _toDisplayString((p.items || []).length), 1 /* TEXT */)
                  ], 10 /* CLASS, PROPS */, _hoisted_35))
                }), 128 /* KEYED_FRAGMENT */))
              ], 64 /* STABLE_FRAGMENT */))
        ]),
        (_ctx.isAdmin)
          ? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
              _cache[11] || (_cache[11] = _createElementVNode("hr", { class: "my-0" }, null, -1 /* CACHED */)),
              _createElementVNode("div", null, [
                _cache[10] || (_cache[10] = _createElementVNode("div", { class: "wl-learn-group-title" }, [
                  _createElementVNode("span", null, [
                    _createElementVNode("i", {
                      class: "bi bi-shield-lock me-1",
                      "aria-hidden": "true"
                    }),
                    _createTextVNode("站長後台")
                  ])
                ], -1 /* CACHED */)),
                _createElementVNode("button", {
                  type: "button",
                  class: _normalizeClass(['btn', 'btn-sm', 'w-100', _ctx.activeMode === 'admin' ? 'btn-warning' : 'btn-outline-warning']),
                  onClick: _ctx.openAdminView
                }, [...(_cache[9] || (_cache[9] = [
                  _createElementVNode("i", {
                    class: "bi bi-sliders me-1",
                    "aria-hidden": "true"
                  }, null, -1 /* CACHED */),
                  _createTextVNode("管理預設包（OWNER） ", -1 /* CACHED */)
                ]))], 10 /* CLASS, PROPS */, _hoisted_38)
              ])
            ], 64 /* STABLE_FRAGMENT */))
          : _createCommentVNode("v-if", true)
      ]),
      _createElementVNode("section", _hoisted_39, [
        (_ctx.activeMode === 'admin' && _ctx.isAdmin)
          ? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
              _createElementVNode("div", _hoisted_40, [
                _cache[15] || (_cache[15] = _createElementVNode("div", null, [
                  _createElementVNode("h1", { class: "h5 fw-bold mb-1" }, [
                    _createElementVNode("i", {
                      class: "bi bi-shield-lock me-1",
                      "aria-hidden": "true"
                    }),
                    _createTextVNode("管理系統預設包")
                  ]),
                  _createElementVNode("p", { class: "small text-muted mb-0" }, [
                    _createTextVNode("僅限環境變數 "),
                    _createElementVNode("code", null, "OWNER_USER"),
                    _createTextVNode(" 使用。")
                  ])
                ], -1 /* CACHED */)),
                _createElementVNode("div", _hoisted_41, [
                  _createElementVNode("button", {
                    type: "button",
                    class: "btn btn-sm btn-primary",
                    onClick: $event => (_ctx.startAdminPackEdit(null))
                  }, [...(_cache[13] || (_cache[13] = [
                    _createElementVNode("i", {
                      class: "bi bi-plus-lg me-1",
                      "aria-hidden": "true"
                    }, null, -1 /* CACHED */),
                    _createTextVNode("新增預設包 ", -1 /* CACHED */)
                  ]))], 8 /* PROPS */, _hoisted_42),
                  _createElementVNode("button", {
                    type: "button",
                    class: "btn btn-sm btn-outline-secondary",
                    disabled: _ctx.busy,
                    onClick: _ctx.exportAdminDefaults
                  }, [...(_cache[14] || (_cache[14] = [
                    _createElementVNode("i", {
                      class: "bi bi-file-earmark-code me-1",
                      "aria-hidden": "true"
                    }, null, -1 /* CACHED */),
                    _createTextVNode("匯出成預設檔（pack-defaults.js） ", -1 /* CACHED */)
                  ]))], 8 /* PROPS */, _hoisted_43)
                ])
              ]),
              _cache[22] || (_cache[22] = _createElementVNode("div", { class: "alert alert-warning small py-2 mb-3" }, [
                _createElementVNode("i", {
                  class: "bi bi-exclamation-triangle-fill me-1",
                  "aria-hidden": "true"
                }),
                _createElementVNode("strong", null, "部署提醒："),
                _createTextVNode("在後台修改的預設包只會寫進目前執行中的資料庫；"),
                _createElementVNode("strong", null, [
                  _createTextVNode("Render 重啟後會被程式碼中的 "),
                  _createElementVNode("code", null, "api/pack-defaults.js"),
                  _createTextVNode(" 覆蓋")
                ]),
                _createTextVNode("。若要永久生效，請按「匯出成預設檔」覆蓋倉庫檔案並提交。 ")
              ], -1 /* CACHED */)),
              (_ctx.adminExportText)
                ? (_openBlock(), _createElementBlock("div", _hoisted_44, [
                    _createElementVNode("div", _hoisted_45, [
                      _cache[16] || (_cache[16] = _createElementVNode("strong", { class: "small" }, [
                        _createTextVNode("匯出結果（可直接覆蓋 "),
                        _createElementVNode("code", null, "api/pack-defaults.js"),
                        _createTextVNode("）")
                      ], -1 /* CACHED */)),
                      _createElementVNode("div", _hoisted_46, [
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-xs btn-outline-primary btn-sm",
                          onClick: $event => (_ctx.copyText(_ctx.adminExportText, '已複製預設檔內容'))
                        }, "複製", 8 /* PROPS */, _hoisted_47),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-xs btn-outline-success btn-sm",
                          onClick: $event => (_ctx.downloadText('pack-defaults.js', _ctx.adminExportText))
                        }, "下載 .js", 8 /* PROPS */, _hoisted_48),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-xs btn-outline-secondary btn-sm",
                          onClick: $event => (_ctx.adminExportText = '')
                        }, "收起", 8 /* PROPS */, _hoisted_49)
                      ])
                    ]),
                    _createElementVNode("pre", _hoisted_50, _toDisplayString(_ctx.adminExportText), 1 /* TEXT */)
                  ]))
                : _createCommentVNode("v-if", true),
              _createElementVNode("div", _hoisted_51, [
                (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.adminPacks, (sp) => {
                  return (_openBlock(), _createElementBlock("button", {
                    key: sp.id,
                    type: "button",
                    class: _normalizeClass(['btn', 'btn-sm', _ctx.adminEditing && _ctx.adminEditing.id === sp.id ? 'btn-primary' : 'btn-outline-secondary']),
                    onClick: $event => (_ctx.startAdminPackEdit(sp))
                  }, _toDisplayString(sp.name) + "（v" + _toDisplayString(sp.version) + "・" + _toDisplayString((sp.items || []).length) + " 筆） ", 11 /* TEXT, CLASS, PROPS */, _hoisted_52))
                }), 128 /* KEYED_FRAGMENT */))
              ]),
              (_ctx.adminEditing)
                ? (_openBlock(), _createElementBlock("div", _hoisted_53, [
                    _createElementVNode("div", _hoisted_54, [
                      _createElementVNode("div", _hoisted_55, [
                        _cache[17] || (_cache[17] = _createElementVNode("label", { class: "form-label small fw-bold" }, "預設包 ID（英數底線連字號）", -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "text",
                          class: "form-control form-control-sm",
                          "onUpdate:modelValue": $event => ((_ctx.adminEditing.id) = $event),
                          disabled: _ctx.adminEditing._existing,
                          placeholder: "例如 sys_w3schools"
                        }, null, 8 /* PROPS */, _hoisted_56), [
                          [
                            _vModelText,
                            _ctx.adminEditing.id,
                            void 0,
                            { trim: true }
                          ]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_57, [
                        _cache[18] || (_cache[18] = _createElementVNode("label", { class: "form-label small fw-bold" }, "名稱", -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "text",
                          class: "form-control form-control-sm",
                          "onUpdate:modelValue": $event => ((_ctx.adminEditing.name) = $event),
                          maxlength: "60"
                        }, null, 8 /* PROPS */, _hoisted_58), [
                          [
                            _vModelText,
                            _ctx.adminEditing.name,
                            void 0,
                            { trim: true }
                          ]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_59, [
                        _cache[19] || (_cache[19] = _createElementVNode("label", { class: "form-label small fw-bold" }, "說明", -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "text",
                          class: "form-control form-control-sm",
                          "onUpdate:modelValue": $event => ((_ctx.adminEditing.description) = $event),
                          maxlength: "300"
                        }, null, 8 /* PROPS */, _hoisted_60), [
                          [
                            _vModelText,
                            _ctx.adminEditing.description,
                            void 0,
                            { trim: true }
                          ]
                        ])
                      ])
                    ]),
                    _createElementVNode("div", _hoisted_61, [
                      _createElementVNode("strong", _hoisted_62, "項目清單（" + _toDisplayString(_ctx.adminEditing.items.length) + " / 200）", 1 /* TEXT */),
                      _createElementVNode("button", {
                        type: "button",
                        class: "btn btn-sm btn-outline-primary",
                        onClick: $event => (_ctx.adminEditing.items.push({ kind: 'link', title: '', url: '' }))
                      }, [...(_cache[20] || (_cache[20] = [
                        _createElementVNode("i", {
                          class: "bi bi-plus-lg me-1",
                          "aria-hidden": "true"
                        }, null, -1 /* CACHED */),
                        _createTextVNode("新增項目 ", -1 /* CACHED */)
                      ]))], 8 /* PROPS */, _hoisted_63)
                    ]),
                    (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.adminEditing.items, (it, idx) => {
                      return (_openBlock(), _createElementBlock("div", {
                        key: idx,
                        class: "row g-2 align-items-center mb-2"
                      }, [
                        _createElementVNode("div", _hoisted_64, [
                          _withDirectives(_createElementVNode("input", {
                            type: "text",
                            class: "form-control form-control-sm",
                            "onUpdate:modelValue": $event => ((it.title) = $event),
                            placeholder: "標題"
                          }, null, 8 /* PROPS */, _hoisted_65), [
                            [
                              _vModelText,
                              it.title,
                              void 0,
                              { trim: true }
                            ]
                          ])
                        ]),
                        _createElementVNode("div", _hoisted_66, [
                          _withDirectives(_createElementVNode("input", {
                            type: "url",
                            class: "form-control form-control-sm",
                            "onUpdate:modelValue": $event => ((it.url) = $event),
                            placeholder: "https://..."
                          }, null, 8 /* PROPS */, _hoisted_67), [
                            [
                              _vModelText,
                              it.url,
                              void 0,
                              { trim: true }
                            ]
                          ])
                        ]),
                        _createElementVNode("div", _hoisted_68, [
                          _createElementVNode("button", {
                            type: "button",
                            class: "btn btn-sm btn-outline-danger w-100",
                            onClick: $event => (_ctx.adminEditing.items.splice(idx, 1))
                          }, "移除", 8 /* PROPS */, _hoisted_69)
                        ])
                      ]))
                    }), 128 /* KEYED_FRAGMENT */)),
                    _createElementVNode("div", _hoisted_70, [
                      _createElementVNode("button", {
                        type: "button",
                        class: "btn btn-sm btn-success",
                        disabled: _ctx.busy,
                        onClick: _ctx.saveAdminPack
                      }, [...(_cache[21] || (_cache[21] = [
                        _createElementVNode("i", {
                          class: "bi bi-check2 me-1",
                          "aria-hidden": "true"
                        }, null, -1 /* CACHED */),
                        _createTextVNode("儲存預設包（版本 +1） ", -1 /* CACHED */)
                      ]))], 8 /* PROPS */, _hoisted_71)
                    ])
                  ]))
                : _createCommentVNode("v-if", true)
            ], 64 /* STABLE_FRAGMENT */))
          : (_ctx.displayPack)
            ? (_openBlock(), _createElementBlock(_Fragment, { key: 1 }, [
                _createElementVNode("div", _hoisted_72, [
                  _createElementVNode("div", null, [
                    _createElementVNode("div", _hoisted_73, [
                      _createElementVNode("h1", _hoisted_74, _toDisplayString(_ctx.displayPack.name), 1 /* TEXT */),
                      (_ctx.displayPack.system)
                        ? (_openBlock(), _createElementBlock("span", _hoisted_75, "預設包"))
                        : (_ctx.sharedPreview)
                          ? (_openBlock(), _createElementBlock("span", _hoisted_76, "公開分享預覽"))
                          : (_ctx.displayPack.visibility === 'public')
                            ? (_openBlock(), _createElementBlock("span", _hoisted_77, "已公開分享"))
                            : _createCommentVNode("v-if", true),
                      _createElementVNode("span", _hoisted_78, "v" + _toDisplayString(_ctx.displayPack.version || 1), 1 /* TEXT */)
                    ]),
                    (_ctx.displayPack.description)
                      ? (_openBlock(), _createElementBlock("p", _hoisted_79, _toDisplayString(_ctx.displayPack.description), 1 /* TEXT */))
                      : _createCommentVNode("v-if", true)
                  ]),
                  (_ctx.isLoggedIn && !_ctx.sharedPreview)
                    ? (_openBlock(), _createElementBlock("div", _hoisted_80, [
                        (!_ctx.displayPack.system)
                          ? (_openBlock(), _createElementBlock(_Fragment, { key: 0 }, [
                              _createElementVNode("button", {
                                type: "button",
                                class: "btn btn-sm btn-outline-primary",
                                onClick: $event => (_ctx.openEditorModal(_ctx.displayPack))
                              }, [...(_cache[23] || (_cache[23] = [
                                _createElementVNode("i", {
                                  class: "bi bi-pencil me-1",
                                  "aria-hidden": "true"
                                }, null, -1 /* CACHED */),
                                _createTextVNode("編輯 ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_81),
                              _createElementVNode("button", {
                                type: "button",
                                class: "btn btn-sm btn-outline-secondary",
                                onClick: $event => (_ctx.openBookmarkPickerModal(_ctx.displayPack))
                              }, [...(_cache[24] || (_cache[24] = [
                                _createElementVNode("i", {
                                  class: "bi bi-bookmarks me-1",
                                  "aria-hidden": "true"
                                }, null, -1 /* CACHED */),
                                _createTextVNode("從書籤加入 ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_82),
                              _createElementVNode("button", {
                                type: "button",
                                class: "btn btn-sm btn-outline-success",
                                onClick: $event => (_ctx.openShareModal(_ctx.displayPack))
                              }, [...(_cache[25] || (_cache[25] = [
                                _createElementVNode("i", {
                                  class: "bi bi-share me-1",
                                  "aria-hidden": "true"
                                }, null, -1 /* CACHED */),
                                _createTextVNode("分享 ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_83),
                              _createElementVNode("button", {
                                type: "button",
                                class: "btn btn-sm btn-outline-secondary",
                                onClick: $event => (_ctx.exportPackJson(_ctx.displayPack))
                              }, [...(_cache[26] || (_cache[26] = [
                                _createElementVNode("i", {
                                  class: "bi bi-download me-1",
                                  "aria-hidden": "true"
                                }, null, -1 /* CACHED */),
                                _createTextVNode("匯出 JSON ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_84),
                              _createElementVNode("button", {
                                type: "button",
                                class: "btn btn-sm btn-outline-danger",
                                onClick: $event => (_ctx.deleteMyPack(_ctx.displayPack))
                              }, [...(_cache[27] || (_cache[27] = [
                                _createElementVNode("i", {
                                  class: "bi bi-trash me-1",
                                  "aria-hidden": "true"
                                }, null, -1 /* CACHED */),
                                _createTextVNode("刪除 ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_85)
                            ], 64 /* STABLE_FRAGMENT */))
                          : (_ctx.displayPack.enabled)
                            ? (_openBlock(), _createElementBlock("button", {
                                key: 1,
                                type: "button",
                                class: "btn btn-sm btn-outline-secondary",
                                onClick: $event => (_ctx.exportPackJson(_ctx.displayPack))
                              }, [...(_cache[28] || (_cache[28] = [
                                _createElementVNode("i", {
                                  class: "bi bi-download me-1",
                                  "aria-hidden": "true"
                                }, null, -1 /* CACHED */),
                                _createTextVNode("匯出 JSON ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_86))
                            : _createCommentVNode("v-if", true)
                      ]))
                    : _createCommentVNode("v-if", true)
                ]),
                _createElementVNode("div", _hoisted_87, [
                  _withDirectives(_createElementVNode("input", {
                    type: "search",
                    class: "form-control form-control-sm",
                    "onUpdate:modelValue": $event => ((_ctx.itemSearch) = $event),
                    placeholder: "搜尋這個內容包裡的標題或網址…"
                  }, null, 8 /* PROPS */, _hoisted_88), [
                    [
                      _vModelText,
                      _ctx.itemSearch,
                      void 0,
                      { trim: true }
                    ]
                  ])
                ]),
                (_ctx.filteredItems.length === 0)
                  ? (_openBlock(), _createElementBlock("div", _hoisted_89, " 這個內容包目前沒有符合條件的項目。 "))
                  : (_openBlock(), _createElementBlock("div", _hoisted_90, [
                      (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.filteredItems, (it) => {
                        return (_openBlock(), _createElementBlock("article", {
                          key: it.id || it.url,
                          class: "wl-learn-item-card"
                        }, [
                          _createElementVNode("div", _hoisted_91, [
                            _createElementVNode("h2", _hoisted_92, _toDisplayString(it.title), 1 /* TEXT */),
                            _createElementVNode("span", _hoisted_93, _toDisplayString(_ctx.kindLabel(it.kind)), 1 /* TEXT */)
                          ]),
                          (it.url)
                            ? (_openBlock(), _createElementBlock("div", {
                                key: 0,
                                class: "wl-learn-item-url",
                                title: it.url
                              }, _toDisplayString(it.url), 9 /* TEXT, PROPS */, _hoisted_94))
                            : _createCommentVNode("v-if", true),
                          _createElementVNode("div", _hoisted_95, [
                            (it.url)
                              ? (_openBlock(), _createElementBlock("button", {
                                  key: 0,
                                  type: "button",
                                  class: "btn btn-sm btn-primary flex-fill",
                                  onClick: $event => (_ctx.openItem(it, true))
                                }, [...(_cache[29] || (_cache[29] = [
                                  _createElementVNode("i", {
                                    class: "bi bi-window me-1",
                                    "aria-hidden": "true"
                                  }, null, -1 /* CACHED */),
                                  _createTextVNode("站內開啟 ", -1 /* CACHED */)
                                ]))], 8 /* PROPS */, _hoisted_96))
                              : _createCommentVNode("v-if", true),
                            (it.url)
                              ? (_openBlock(), _createElementBlock("a", {
                                  key: 1,
                                  href: it.url,
                                  target: "_blank",
                                  rel: "noopener noreferrer",
                                  class: "btn btn-sm btn-outline-secondary",
                                  title: "新分頁開啟"
                                }, [...(_cache[30] || (_cache[30] = [
                                  _createElementVNode("i", {
                                    class: "bi bi-box-arrow-up-right",
                                    "aria-hidden": "true"
                                  }, null, -1 /* CACHED */)
                                ]))], 8 /* PROPS */, _hoisted_97))
                              : _createCommentVNode("v-if", true)
                          ])
                        ]))
                      }), 128 /* KEYED_FRAGMENT */))
                    ]))
              ], 64 /* STABLE_FRAGMENT */))
            : (_openBlock(), _createElementBlock("div", _hoisted_98, " 請從左側選擇一個預設包或自己的內容包開始瀏覽。 "))
      ])
    ]),
    _createElementVNode("div", _hoisted_99, [
      _createElementVNode("div", _hoisted_100, [
        _createElementVNode("div", _hoisted_101, [
          _createElementVNode("div", _hoisted_102, [
            _createElementVNode("h5", _hoisted_103, _toDisplayString(_ctx.editorForm.id ? '編輯內容包' : '新增內容包'), 1 /* TEXT */),
            _cache[31] || (_cache[31] = _createElementVNode("button", {
              type: "button",
              class: "btn-close",
              "data-bs-dismiss": "modal",
              "aria-label": "關閉"
            }, null, -1 /* CACHED */))
          ]),
          _createElementVNode("div", _hoisted_104, [
            _createElementVNode("div", _hoisted_105, [
              _cache[32] || (_cache[32] = _createElementVNode("label", { class: "form-label fw-bold small" }, "名稱（1～60 字）", -1 /* CACHED */)),
              _withDirectives(_createElementVNode("input", {
                type: "text",
                class: "form-control",
                "onUpdate:modelValue": $event => ((_ctx.editorForm.name) = $event),
                maxlength: "60"
              }, null, 8 /* PROPS */, _hoisted_106), [
                [
                  _vModelText,
                  _ctx.editorForm.name,
                  void 0,
                  { trim: true }
                ]
              ])
            ]),
            _createElementVNode("div", _hoisted_107, [
              _cache[33] || (_cache[33] = _createElementVNode("label", { class: "form-label fw-bold small" }, "說明（選填，最多 300 字）", -1 /* CACHED */)),
              _withDirectives(_createElementVNode("textarea", {
                class: "form-control",
                rows: "2",
                "onUpdate:modelValue": $event => ((_ctx.editorForm.description) = $event),
                maxlength: "300"
              }, null, 8 /* PROPS */, _hoisted_108), [
                [
                  _vModelText,
                  _ctx.editorForm.description,
                  void 0,
                  { trim: true }
                ]
              ])
            ]),
            _createElementVNode("div", _hoisted_109, [
              _createElementVNode("strong", _hoisted_110, "包內項目（" + _toDisplayString(_ctx.editorForm.items.length) + " / 200）", 1 /* TEXT */),
              _createElementVNode("button", {
                type: "button",
                class: "btn btn-sm btn-outline-primary",
                onClick: $event => (_ctx.editorForm.items.push({ kind: 'link', title: '', url: '' }))
              }, [...(_cache[34] || (_cache[34] = [
                _createElementVNode("i", {
                  class: "bi bi-plus-lg me-1",
                  "aria-hidden": "true"
                }, null, -1 /* CACHED */),
                _createTextVNode("新增一筆 ", -1 /* CACHED */)
              ]))], 8 /* PROPS */, _hoisted_111)
            ]),
            (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.editorForm.items, (it, idx) => {
              return (_openBlock(), _createElementBlock("div", {
                key: idx,
                class: "row g-2 align-items-center mb-2"
              }, [
                _createElementVNode("div", _hoisted_112, [
                  _withDirectives(_createElementVNode("input", {
                    type: "text",
                    class: "form-control form-control-sm",
                    "onUpdate:modelValue": $event => ((it.title) = $event),
                    placeholder: "標題"
                  }, null, 8 /* PROPS */, _hoisted_113), [
                    [
                      _vModelText,
                      it.title,
                      void 0,
                      { trim: true }
                    ]
                  ])
                ]),
                _createElementVNode("div", _hoisted_114, [
                  _withDirectives(_createElementVNode("input", {
                    type: "url",
                    class: "form-control form-control-sm",
                    "onUpdate:modelValue": $event => ((it.url) = $event),
                    placeholder: "https://..."
                  }, null, 8 /* PROPS */, _hoisted_115), [
                    [
                      _vModelText,
                      it.url,
                      void 0,
                      { trim: true }
                    ]
                  ])
                ]),
                _createElementVNode("div", _hoisted_116, [
                  _createElementVNode("button", {
                    type: "button",
                    class: "btn btn-sm btn-outline-danger w-100",
                    onClick: $event => (_ctx.editorForm.items.splice(idx, 1))
                  }, "移除", 8 /* PROPS */, _hoisted_117)
                ])
              ]))
            }), 128 /* KEYED_FRAGMENT */))
          ]),
          _createElementVNode("div", _hoisted_118, [
            _cache[35] || (_cache[35] = _createElementVNode("button", {
              type: "button",
              class: "btn btn-secondary",
              "data-bs-dismiss": "modal"
            }, "取消", -1 /* CACHED */)),
            _createElementVNode("button", {
              type: "button",
              class: "btn btn-primary",
              disabled: _ctx.busy,
              onClick: _ctx.saveEditorPack
            }, "儲存內容包", 8 /* PROPS */, _hoisted_119)
          ])
        ])
      ])
    ]),
    _createElementVNode("div", _hoisted_120, [
      _createElementVNode("div", _hoisted_121, [
        _createElementVNode("div", _hoisted_122, [
          _createElementVNode("div", _hoisted_123, [
            _createElementVNode("h5", _hoisted_124, _toDisplayString(_ctx.pickerTargetPack ? ('從書籤加入：' + _ctx.pickerTargetPack.name) : '勾選書籤建立新內容包'), 1 /* TEXT */),
            _cache[36] || (_cache[36] = _createElementVNode("button", {
              type: "button",
              class: "btn-close",
              "data-bs-dismiss": "modal",
              "aria-label": "關閉"
            }, null, -1 /* CACHED */))
          ]),
          _createElementVNode("div", _hoisted_125, [
            (!_ctx.pickerTargetPack)
              ? (_openBlock(), _createElementBlock("div", _hoisted_126, [
                  _cache[37] || (_cache[37] = _createElementVNode("label", { class: "form-label fw-bold small" }, "新內容包名稱", -1 /* CACHED */)),
                  _withDirectives(_createElementVNode("input", {
                    type: "text",
                    class: "form-control",
                    "onUpdate:modelValue": $event => ((_ctx.pickerNewName) = $event),
                    maxlength: "60",
                    placeholder: "例如：前端學習清單"
                  }, null, 8 /* PROPS */, _hoisted_127), [
                    [
                      _vModelText,
                      _ctx.pickerNewName,
                      void 0,
                      { trim: true }
                    ]
                  ])
                ]))
              : _createCommentVNode("v-if", true),
            _createElementVNode("div", _hoisted_128, [
              _withDirectives(_createElementVNode("input", {
                type: "search",
                class: "form-control form-control-sm",
                "onUpdate:modelValue": $event => ((_ctx.pickerSearch) = $event),
                placeholder: "篩選書籤標題或網址…"
              }, null, 8 /* PROPS */, _hoisted_129), [
                [
                  _vModelText,
                  _ctx.pickerSearch,
                  void 0,
                  { trim: true }
                ]
              ])
            ]),
            (_ctx.pickerLoading)
              ? (_openBlock(), _createElementBlock("div", _hoisted_130, "載入書籤中…"))
              : (_openBlock(), _createElementBlock("div", _hoisted_131, [
                  (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.filteredPickerBookmarks, (b) => {
                    return (_openBlock(), _createElementBlock("label", {
                      key: b.id,
                      class: "list-group-item d-flex align-items-center gap-2"
                    }, [
                      _withDirectives(_createElementVNode("input", {
                        type: "checkbox",
                        class: "form-check-input mt-0",
                        value: b.id,
                        "onUpdate:modelValue": $event => ((_ctx.pickerSelectedIds) = $event)
                      }, null, 8 /* PROPS */, _hoisted_132), [
                        [_vModelCheckbox, _ctx.pickerSelectedIds]
                      ]),
                      _createElementVNode("div", _hoisted_133, [
                        _createElementVNode("div", _hoisted_134, _toDisplayString(b.title || '（未命名）'), 1 /* TEXT */),
                        _createElementVNode("div", _hoisted_135, _toDisplayString(b.url), 1 /* TEXT */)
                      ])
                    ]))
                  }), 128 /* KEYED_FRAGMENT */))
                ]))
          ]),
          _createElementVNode("div", _hoisted_136, [
            _createElementVNode("span", _hoisted_137, "已勾選 " + _toDisplayString(_ctx.pickerSelectedIds.length) + " 筆", 1 /* TEXT */),
            _cache[38] || (_cache[38] = _createElementVNode("button", {
              type: "button",
              class: "btn btn-secondary",
              "data-bs-dismiss": "modal"
            }, "取消", -1 /* CACHED */)),
            _createElementVNode("button", {
              type: "button",
              class: "btn btn-primary",
              disabled: _ctx.busy || _ctx.pickerSelectedIds.length === 0,
              onClick: _ctx.confirmBookmarkPicker
            }, "確認加入", 8 /* PROPS */, _hoisted_138)
          ])
        ])
      ])
    ]),
    _createElementVNode("div", _hoisted_139, [
      _createElementVNode("div", _hoisted_140, [
        _createElementVNode("div", _hoisted_141, [
          _cache[43] || (_cache[43] = _createElementVNode("div", { class: "modal-header" }, [
            _createElementVNode("h5", { class: "modal-title" }, "匯入內容包"),
            _createElementVNode("button", {
              type: "button",
              class: "btn-close",
              "data-bs-dismiss": "modal",
              "aria-label": "關閉"
            })
          ], -1 /* CACHED */)),
          _createElementVNode("div", _hoisted_142, [
            _createElementVNode("div", _hoisted_143, [
              _cache[39] || (_cache[39] = _createElementVNode("label", { class: "form-label fw-bold small" }, "方式一：輸入 24 字元分享碼", -1 /* CACHED */)),
              _createElementVNode("div", _hoisted_144, [
                _withDirectives(_createElementVNode("input", {
                  type: "text",
                  class: "form-control",
                  "onUpdate:modelValue": $event => ((_ctx.importCode) = $event),
                  placeholder: "貼上別人的分享碼"
                }, null, 8 /* PROPS */, _hoisted_145), [
                  [
                    _vModelText,
                    _ctx.importCode,
                    void 0,
                    { trim: true }
                  ]
                ]),
                _createElementVNode("button", {
                  type: "button",
                  class: "btn btn-primary",
                  disabled: _ctx.busy || !_ctx.importCode,
                  onClick: _ctx.importByCode
                }, "匯入", 8 /* PROPS */, _hoisted_146)
              ])
            ]),
            _cache[42] || (_cache[42] = _createElementVNode("hr", null, null, -1 /* CACHED */)),
            _createElementVNode("div", null, [
              _cache[40] || (_cache[40] = _createElementVNode("label", { class: "form-label fw-bold small" }, "方式二：上傳內容包 JSON 檔", -1 /* CACHED */)),
              _createElementVNode("input", {
                type: "file",
                class: "form-control form-control-sm",
                accept: ".json,application/json",
                onChange: _ctx.importByFile
              }, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_147),
              _cache[41] || (_cache[41] = _createElementVNode("div", { class: "form-text" }, "匯入別人的包會複製成你自己的私人包，互不影響。", -1 /* CACHED */))
            ])
          ])
        ])
      ])
    ]),
    _createElementVNode("div", _hoisted_148, [
      _createElementVNode("div", _hoisted_149, [
        (_ctx.shareTarget)
          ? (_openBlock(), _createElementBlock("div", _hoisted_150, [
              _createElementVNode("div", _hoisted_151, [
                _createElementVNode("h5", _hoisted_152, "公開分享：" + _toDisplayString(_ctx.shareTarget.name), 1 /* TEXT */),
                _cache[44] || (_cache[44] = _createElementVNode("button", {
                  type: "button",
                  class: "btn-close",
                  "data-bs-dismiss": "modal",
                  "aria-label": "關閉"
                }, null, -1 /* CACHED */))
              ]),
              _createElementVNode("div", _hoisted_153, [
                _createElementVNode("div", _hoisted_154, [
                  _createElementVNode("input", {
                    class: "form-check-input",
                    type: "checkbox",
                    id: "packShareToggle",
                    checked: _ctx.shareTarget.visibility === 'public',
                    disabled: _ctx.busy,
                    onChange: $event => (_ctx.togglePackShare($event.target.checked))
                  }, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_155),
                  _cache[45] || (_cache[45] = _createElementVNode("label", {
                    class: "form-check-label fw-bold",
                    for: "packShareToggle"
                  }, "開啟公開分享連結（唯讀）", -1 /* CACHED */))
                ]),
                (_ctx.shareTarget.visibility === 'public' && _ctx.shareTarget.shareCode)
                  ? (_openBlock(), _createElementBlock("div", _hoisted_156, [
                      _cache[48] || (_cache[48] = _createElementVNode("label", { class: "form-label small fw-bold" }, "分享連結", -1 /* CACHED */)),
                      _createElementVNode("div", _hoisted_157, [
                        _createElementVNode("input", {
                          type: "text",
                          class: "form-control",
                          readonly: "",
                          value: _ctx.shareLinkFor(_ctx.shareTarget.shareCode)
                        }, null, 8 /* PROPS */, _hoisted_158),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-outline-primary",
                          onClick: $event => (_ctx.copyText(_ctx.shareLinkFor(_ctx.shareTarget.shareCode), '已複製分享連結'))
                        }, "複製連結", 8 /* PROPS */, _hoisted_159)
                      ]),
                      (_ctx.shareLocalOnly)
                        ? (_openBlock(), _createElementBlock("p", _hoisted_160, [...(_cache[46] || (_cache[46] = [
                            _createElementVNode("i", {
                              class: "bi bi-exclamation-triangle",
                              "aria-hidden": "true"
                            }, null, -1 /* CACHED */),
                            _createTextVNode(" 這是本機網址，別人打不開；請站長在主頁「公開書架設定」填「分享用網址」（或部署到 Render）後才能分享。", -1 /* CACHED */)
                          ]))]))
                        : _createCommentVNode("v-if", true),
                      _cache[49] || (_cache[49] = _createElementVNode("label", { class: "form-label small fw-bold" }, "分享碼", -1 /* CACHED */)),
                      _createElementVNode("div", _hoisted_161, [
                        _createElementVNode("input", {
                          type: "text",
                          class: "form-control",
                          readonly: "",
                          value: _ctx.shareTarget.shareCode
                        }, null, 8 /* PROPS */, _hoisted_162),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-outline-secondary",
                          onClick: $event => (_ctx.copyText(_ctx.shareTarget.shareCode, '已複製分享碼'))
                        }, "複製代碼", 8 /* PROPS */, _hoisted_163)
                      ]),
                      _createElementVNode("button", {
                        type: "button",
                        class: "btn btn-sm btn-outline-warning",
                        disabled: _ctx.busy,
                        onClick: _ctx.regeneratePackShare
                      }, [...(_cache[47] || (_cache[47] = [
                        _createElementVNode("i", {
                          class: "bi bi-arrow-repeat me-1",
                          "aria-hidden": "true"
                        }, null, -1 /* CACHED */),
                        _createTextVNode("重新產生分享碼（舊連結將立即失效） ", -1 /* CACHED */)
                      ]))], 8 /* PROPS */, _hoisted_164)
                    ]))
                  : (_openBlock(), _createElementBlock("p", _hoisted_165, "目前為私人內容包；關閉公開後原分享碼即立即失效。"))
              ])
            ]))
          : _createCommentVNode("v-if", true)
      ])
    ])
  ], 64 /* STABLE_FRAGMENT */))
}
})(window.Vue);

window.WL_VUE_RENDER.watchHistory = (function (Vue) {
const { createElementVNode: _createElementVNode, openBlock: _openBlock, createElementBlock: _createElementBlock, createCommentVNode: _createCommentVNode, renderList: _renderList, Fragment: _Fragment, normalizeClass: _normalizeClass, toDisplayString: _toDisplayString, createTextVNode: _createTextVNode, normalizeStyle: _normalizeStyle } = Vue

const _hoisted_1 = {
  key: 0,
  class: "col-12 py-5 text-center text-muted"
}
const _hoisted_2 = { class: "card watch-history-card watch-history-card-compact h-100 shadow-sm border-0 position-relative" }
const _hoisted_3 = { class: "watch-history-cover-wrap" }
const _hoisted_4 = ["onClick"]
const _hoisted_5 = ["src", "alt", "onError"]
const _hoisted_6 = { class: "watch-history-progress-bar" }
const _hoisted_7 = { class: "card-body p-2 d-flex flex-column" }
const _hoisted_8 = ["title"]
const _hoisted_9 = { class: "history-ep-title-badge text-truncate mb-1" }
const _hoisted_10 = { class: "d-flex align-items-center justify-content-between text-muted small mt-auto mb-2 wl-fs-072" }
const _hoisted_11 = { class: "fw-bold text-secondary" }
const _hoisted_12 = ["onClick"]

return function render(_ctx, _cache) {
  return (_openBlock(), _createElementBlock(_Fragment, null, [
    (_ctx.items.length === 0)
      ? (_openBlock(), _createElementBlock("div", _hoisted_1, [...(_cache[0] || (_cache[0] = [
          _createElementVNode("i", { class: "bi bi-clock-history fs-1 d-block mb-3 text-secondary opacity-50" }, null, -1 /* CACHED */),
          _createElementVNode("h6", { class: "fw-bold" }, "目前尚無任何播放紀錄", -1 /* CACHED */),
          _createElementVNode("p", { class: "small text-muted mb-0" }, "當你在圖書館觀看動漫劇院、Bilibili 或 YouTube 影片時，系統會自動為你記錄集數與進度，隨時一鍵接續開播！", -1 /* CACHED */)
        ]))]))
      : _createCommentVNode("v-if", true),
    (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.items, (r) => {
      return (_openBlock(), _createElementBlock("div", {
        key: r.item.id,
        class: "col-6 col-md-4 col-lg-3 col-xl-2"
      }, [
        _createElementVNode("div", _hoisted_2, [
          _createElementVNode("div", _hoisted_3, [
            _createElementVNode("span", {
              class: _normalizeClass(["badge watch-history-badge", r.platform.cls]),
              style: _normalizeStyle(r.platform.style)
            }, [
              _createElementVNode("i", {
                class: _normalizeClass(["bi me-1", r.platform.icon])
              }, null, 2 /* CLASS */),
              _createTextVNode(_toDisplayString(r.platform.label), 1 /* TEXT */)
            ], 6 /* CLASS, STYLE */),
            _createElementVNode("button", {
              type: "button",
              class: "watch-history-del-btn",
              onClick: $event => (_ctx.remove(r.item.id, $event)),
              title: "刪除此紀錄"
            }, [...(_cache[1] || (_cache[1] = [
              _createElementVNode("i", { class: "bi bi-x-lg" }, null, -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_4),
            _createElementVNode("img", {
              src: r.item.cover || r.fallback,
              class: "watch-history-cover",
              alt: r.item.title,
              loading: "lazy",
              onError: $event => (_ctx.useFallback($event, r.fallback))
            }, null, 40 /* PROPS, NEED_HYDRATION */, _hoisted_5),
            _createElementVNode("div", _hoisted_6, [
              _createElementVNode("div", {
                class: "watch-history-progress-fill",
                style: _normalizeStyle({ width: r.pct + '%' })
              }, null, 4 /* STYLE */)
            ])
          ]),
          _createElementVNode("div", _hoisted_7, [
            _createElementVNode("h6", {
              class: "fw-bold mb-1 text-truncate wl-fs-082",
              title: r.item.title
            }, _toDisplayString(r.item.title), 9 /* TEXT, PROPS */, _hoisted_8),
            _createElementVNode("div", _hoisted_9, _toDisplayString(r.item.epTitle || ""), 1 /* TEXT */),
            _createElementVNode("div", _hoisted_10, [
              _createElementVNode("span", null, [
                _cache[2] || (_cache[2] = _createElementVNode("i", { class: "bi bi-clock me-1" }, null, -1 /* CACHED */)),
                _createTextVNode(_toDisplayString(r.timeStr), 1 /* TEXT */)
              ]),
              _createElementVNode("span", _hoisted_11, _toDisplayString(r.pct > 0 ? r.pct + "%" : "未看完"), 1 /* TEXT */)
            ]),
            _createElementVNode("button", {
              class: "btn btn-danger btn-sm rounded-pill w-100 fw-semibold d-flex align-items-center justify-content-center gap-1 shadow-sm",
              onClick: $event => (_ctx.resume(r.item.id))
            }, [...(_cache[3] || (_cache[3] = [
              _createElementVNode("i", { class: "bi bi-play-fill fs-6" }, null, -1 /* CACHED */),
              _createTextVNode(" 繼續播放 ", -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_12)
          ])
        ])
      ]))
    }), 128 /* KEYED_FRAGMENT */))
  ], 64 /* STABLE_FRAGMENT */))
}
})(window.Vue);

window.WL_VUE_RENDER.gameHub = (function (Vue) {
const { createElementVNode: _createElementVNode, openBlock: _openBlock, createElementBlock: _createElementBlock, createCommentVNode: _createCommentVNode, createTextVNode: _createTextVNode, toDisplayString: _toDisplayString, vModelText: _vModelText, withDirectives: _withDirectives, renderList: _renderList, Fragment: _Fragment, vModelSelect: _vModelSelect, normalizeClass: _normalizeClass, vModelCheckbox: _vModelCheckbox, withModifiers: _withModifiers } = Vue

const _hoisted_1 = { class: "modal-header border-bottom border-secondary py-3 px-4 bg-black" }
const _hoisted_2 = { class: "d-flex align-items-center gap-2" }
const _hoisted_3 = {
  class: "modal-title fw-bold mb-0 text-white",
  id: "gameHubModalLabel"
}
const _hoisted_4 = { key: 0 }
const _hoisted_5 = { key: 1 }
const _hoisted_6 = { class: "d-flex align-items-center gap-1.5 gap-md-2 ms-auto flex-shrink-0" }
const _hoisted_7 = ["onClick"]
const _hoisted_8 = ["onClick"]
const _hoisted_9 = ["onClick"]
const _hoisted_10 = ["onClick"]
const _hoisted_11 = { class: "modal-body p-4 bg-dark" }
const _hoisted_12 = { key: 0 }
const _hoisted_13 = { class: "d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3" }
const _hoisted_14 = { class: "d-flex flex-wrap align-items-center gap-2" }
const _hoisted_15 = ["disabled", "onClick"]
const _hoisted_16 = { class: "small text-white-50" }
const _hoisted_17 = { class: "d-flex flex-wrap align-items-center gap-2" }
const _hoisted_18 = ["disabled", "onClick"]
const _hoisted_19 = ["disabled", "onClick"]
const _hoisted_20 = {
  key: 0,
  class: "card bg-black border-warning border-opacity-50 rounded-3 mb-3"
}
const _hoisted_21 = { class: "card-header border-bottom border-secondary py-2 px-3 d-flex align-items-center justify-content-between" }
const _hoisted_22 = { class: "fw-bold small text-warning" }
const _hoisted_23 = { key: 0 }
const _hoisted_24 = { key: 1 }
const _hoisted_25 = ["onClick"]
const _hoisted_26 = ["onSubmit"]
const _hoisted_27 = { class: "row g-3" }
const _hoisted_28 = { class: "col-12 col-md-6" }
const _hoisted_29 = ["onUpdate:modelValue"]
const _hoisted_30 = { class: "col-12 col-md-6" }
const _hoisted_31 = ["onUpdate:modelValue"]
const _hoisted_32 = { class: "col-12 col-md-5" }
const _hoisted_33 = ["onUpdate:modelValue"]
const _hoisted_34 = { class: "col-12 col-md-7" }
const _hoisted_35 = { class: "d-flex align-items-center gap-2" }
const _hoisted_36 = ["onUpdate:modelValue"]
const _hoisted_37 = ["value"]
const _hoisted_38 = { class: "col-12" }
const _hoisted_39 = ["onUpdate:modelValue"]
const _hoisted_40 = { class: "col-12" }
const _hoisted_41 = ["onUpdate:modelValue"]
const _hoisted_42 = { class: "col-12 d-flex flex-wrap align-items-center justify-content-between gap-2" }
const _hoisted_43 = { class: "form-check" }
const _hoisted_44 = ["onUpdate:modelValue"]
const _hoisted_45 = { class: "d-flex align-items-center gap-2" }
const _hoisted_46 = ["onClick"]
const _hoisted_47 = {
  type: "submit",
  class: "btn btn-sm btn-warning text-dark fw-bold rounded-pill px-3"
}
const _hoisted_48 = { key: 0 }
const _hoisted_49 = { key: 1 }
const _hoisted_50 = {
  key: 1,
  class: "text-center py-4 border border-secondary border-opacity-50 rounded-3 text-white-50 small mb-3"
}
const _hoisted_51 = {
  key: 2,
  class: "list-group mb-3"
}
const _hoisted_52 = { class: "d-flex flex-column gap-1 overflow-hidden wl-flex-grow-min0" }
const _hoisted_53 = { class: "d-flex flex-wrap align-items-center gap-2" }
const _hoisted_54 = { class: "small text-white-50 font-monospace" }
const _hoisted_55 = {
  key: 0,
  class: "badge bg-secondary-subtle text-light border border-secondary wl-fs-068"
}
const _hoisted_56 = { class: "fw-semibold text-white text-break" }
const _hoisted_57 = ["title"]
const _hoisted_58 = { class: "d-flex align-items-center gap-1 flex-shrink-0" }
const _hoisted_59 = ["disabled", "onClick"]
const _hoisted_60 = ["disabled", "onClick"]
const _hoisted_61 = ["disabled", "onClick"]
const _hoisted_62 = ["disabled", "onClick"]
const _hoisted_63 = {
  key: 3,
  class: "card bg-black border-info border-opacity-50 rounded-3 mb-3"
}
const _hoisted_64 = { class: "card-header border-bottom border-secondary py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2" }
const _hoisted_65 = { class: "small fw-bold text-info" }
const _hoisted_66 = { class: "d-flex align-items-center gap-2" }
const _hoisted_67 = ["onClick"]
const _hoisted_68 = ["onClick"]
const _hoisted_69 = ["onClick"]
const _hoisted_70 = { class: "card-body p-2" }
const _hoisted_71 = ["value"]
const _hoisted_72 = { class: "d-flex flex-wrap align-items-center justify-content-between gap-2 pt-3 border-top border-secondary" }
const _hoisted_73 = ["disabled", "onClick"]
const _hoisted_74 = { class: "d-flex flex-wrap align-items-center gap-2" }
const _hoisted_75 = {
  key: 0,
  class: "badge bg-warning text-dark fw-semibold px-2 py-1"
}
const _hoisted_76 = ["disabled", "onClick"]
const _hoisted_77 = { key: 0 }
const _hoisted_78 = { key: 1 }
const _hoisted_79 = { key: 2 }
const _hoisted_80 = { key: 1 }
const _hoisted_81 = { class: "row align-items-center mb-4 g-2" }
const _hoisted_82 = { class: "col-12 col-md-6" }
const _hoisted_83 = { class: "input-group input-group-sm" }
const _hoisted_84 = ["onUpdate:modelValue"]
const _hoisted_85 = {
  class: "row row-cols-1 row-cols-sm-2 row-cols-lg-3 g-3",
  id: "gameHubGridContainer"
}
const _hoisted_86 = { class: "card h-100 spotlight-card border-glow game-card-glass shadow-sm rounded-4 overflow-hidden text-white" }
const _hoisted_87 = { class: "card-body p-3 d-flex flex-column" }
const _hoisted_88 = { class: "d-flex align-items-center justify-content-between mb-2" }
const _hoisted_89 = { class: "fw-bold mb-1 text-white" }
const _hoisted_90 = { class: "mb-2 d-flex flex-wrap gap-1" }
const _hoisted_91 = { class: "badge bg-secondary-subtle text-light border border-secondary border-opacity-50 small wl-fs-068" }
const _hoisted_92 = { class: "small text-white-50 mb-3 flex-grow-1 wl-game-card-desc" }
const _hoisted_93 = { class: "game-card-actions d-flex align-items-center gap-1.5 mt-auto pt-2 border-top border-secondary border-opacity-25" }
const _hoisted_94 = ["onClick"]
const _hoisted_95 = ["onClick"]
const _hoisted_96 = ["onClick"]
const _hoisted_97 = ["onClick", "title"]
const _hoisted_98 = { class: "col" }
const _hoisted_99 = ["onClick"]

return function render(_ctx, _cache) {
  return (_openBlock(), _createElementBlock(_Fragment, null, [
    _createElementVNode("div", _hoisted_1, [
      _createElementVNode("div", _hoisted_2, [
        _cache[1] || (_cache[1] = _createElementVNode("span", { class: "badge bg-warning text-dark fw-bold" }, "Game Hub", -1 /* CACHED */)),
        _createElementVNode("h5", _hoisted_3, [
          _cache[0] || (_cache[0] = _createElementVNode("i", { class: "bi bi-controller text-warning me-1" }, null, -1 /* CACHED */)),
          (!_ctx.adminMode)
            ? (_openBlock(), _createElementBlock("span", _hoisted_4, "ACG 遊戲專區與攻略資料庫"))
            : (_openBlock(), _createElementBlock("span", _hoisted_5, "遊戲專區站長後台"))
        ])
      ]),
      _createElementVNode("div", _hoisted_6, [
        (!_ctx.adminMode)
          ? (_openBlock(), _createElementBlock("button", {
              key: 0,
              class: "btn btn-sm btn-outline-light game-hub-round-btn d-flex align-items-center justify-content-center",
              onClick: _ctx.resetDefaults,
              title: "恢復所有被刪除的預設遊戲卡片"
            }, [...(_cache[2] || (_cache[2] = [
              _createElementVNode("i", { class: "bi bi-arrow-counterclockwise" }, null, -1 /* CACHED */),
              _createElementVNode("span", { class: "d-none d-md-inline ms-1" }, "恢復預設", -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_7))
          : _createCommentVNode("v-if", true),
        (!_ctx.adminMode)
          ? (_openBlock(), _createElementBlock("button", {
              key: 1,
              class: "btn btn-sm btn-outline-warning game-hub-round-btn d-flex align-items-center justify-content-center",
              onClick: _ctx.openAddForm,
              title: "自定義加入遊戲/Wiki"
            }, [...(_cache[3] || (_cache[3] = [
              _createElementVNode("i", { class: "bi bi-plus-lg" }, null, -1 /* CACHED */),
              _createElementVNode("span", { class: "d-none d-md-inline ms-1" }, "自訂加入", -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_8))
          : _createCommentVNode("v-if", true),
        (_ctx.isOwner && !_ctx.adminMode)
          ? (_openBlock(), _createElementBlock("button", {
              key: 2,
              class: "btn btn-sm btn-outline-info game-hub-round-btn d-flex align-items-center justify-content-center",
              onClick: _ctx.enterAdminMode,
              title: "站長後台：管理全站預設卡片"
            }, [...(_cache[4] || (_cache[4] = [
              _createElementVNode("i", { class: "bi bi-shield-lock" }, null, -1 /* CACHED */),
              _createElementVNode("span", { class: "d-none d-md-inline ms-1" }, "站長後台", -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_9))
          : _createCommentVNode("v-if", true),
        (_ctx.adminMode)
          ? (_openBlock(), _createElementBlock("button", {
              key: 3,
              class: "btn btn-sm btn-outline-light game-hub-round-btn d-flex align-items-center justify-content-center",
              onClick: _ctx.exitAdminMode,
              title: "回到遊戲清單"
            }, [...(_cache[5] || (_cache[5] = [
              _createElementVNode("i", { class: "bi bi-arrow-left" }, null, -1 /* CACHED */),
              _createElementVNode("span", { class: "d-none d-md-inline ms-1" }, "回到遊戲清單", -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_10))
          : _createCommentVNode("v-if", true),
        _cache[6] || (_cache[6] = _createElementVNode("button", {
          type: "button",
          class: "btn-close btn-close-white ms-1",
          "data-bs-dismiss": "modal",
          "aria-label": "關閉"
        }, null, -1 /* CACHED */))
      ])
    ]),
    _createElementVNode("div", _hoisted_11, [
      (_ctx.adminMode)
        ? (_openBlock(), _createElementBlock("div", _hoisted_12, [
            _cache[28] || (_cache[28] = _createElementVNode("div", { class: "alert alert-info bg-black border-info border-opacity-50 text-light small d-flex align-items-start gap-2 mb-3 rounded-3" }, [
              _createElementVNode("i", { class: "bi bi-info-circle-fill text-info mt-1 flex-shrink-0" }),
              _createElementVNode("div", null, "這裡改的是全站預設卡片，存檔後所有人都會看到；Render 重新部署會回到程式檔版本，要永久保留請用『匯出成程式檔』貼回 api/game-defaults.js。")
            ], -1 /* CACHED */)),
            _createElementVNode("div", _hoisted_13, [
              _createElementVNode("div", _hoisted_14, [
                _createElementVNode("button", {
                  type: "button",
                  class: "btn btn-sm btn-warning text-dark fw-semibold rounded-pill px-3",
                  disabled: _ctx.adminBusy,
                  onClick: _ctx.openAdminCreateForm
                }, [...(_cache[7] || (_cache[7] = [
                  _createElementVNode("i", { class: "bi bi-plus-lg me-1" }, null, -1 /* CACHED */),
                  _createTextVNode("新增卡片 ", -1 /* CACHED */)
                ]))], 8 /* PROPS */, _hoisted_15),
                _createElementVNode("span", _hoisted_16, "目前共 " + _toDisplayString(_ctx.adminDraft.length) + " 張預設卡片", 1 /* TEXT */)
              ]),
              _createElementVNode("div", _hoisted_17, [
                _createElementVNode("button", {
                  type: "button",
                  class: "btn btn-sm btn-outline-info rounded-pill px-3",
                  disabled: _ctx.adminBusy,
                  onClick: _ctx.exportAdminDefaults
                }, [...(_cache[8] || (_cache[8] = [
                  _createElementVNode("i", { class: "bi bi-file-earmark-code me-1" }, null, -1 /* CACHED */),
                  _createTextVNode("匯出成程式檔 ", -1 /* CACHED */)
                ]))], 8 /* PROPS */, _hoisted_18),
                _createElementVNode("button", {
                  type: "button",
                  class: "btn btn-sm btn-outline-danger rounded-pill px-3",
                  disabled: _ctx.adminBusy,
                  onClick: _ctx.resetAdminDefaults
                }, [...(_cache[9] || (_cache[9] = [
                  _createElementVNode("i", { class: "bi bi-arrow-counterclockwise me-1" }, null, -1 /* CACHED */),
                  _createTextVNode("還原成程式檔預設 ", -1 /* CACHED */)
                ]))], 8 /* PROPS */, _hoisted_19)
              ])
            ]),
            (_ctx.adminFormOpen)
              ? (_openBlock(), _createElementBlock("div", _hoisted_20, [
                  _createElementVNode("div", _hoisted_21, [
                    _createElementVNode("span", _hoisted_22, [
                      _cache[10] || (_cache[10] = _createElementVNode("i", { class: "bi bi-pencil-square me-1" }, null, -1 /* CACHED */)),
                      (_ctx.adminEditIndex >= 0)
                        ? (_openBlock(), _createElementBlock("span", _hoisted_23, "編輯預設卡片（第 " + _toDisplayString(_ctx.adminEditIndex + 1) + " 張）", 1 /* TEXT */))
                        : (_openBlock(), _createElementBlock("span", _hoisted_24, "新增預設卡片"))
                    ]),
                    _createElementVNode("button", {
                      type: "button",
                      class: "btn btn-sm btn-link text-white-50 p-0 text-decoration-none",
                      onClick: _ctx.cancelAdminForm
                    }, "取消", 8 /* PROPS */, _hoisted_25)
                  ]),
                  _createElementVNode("form", {
                    class: "card-body p-3",
                    novalidate: "",
                    onSubmit: _withModifiers(_ctx.submitAdminForm, ["prevent"])
                  }, [
                    _createElementVNode("div", _hoisted_27, [
                      _createElementVNode("div", _hoisted_28, [
                        _cache[11] || (_cache[11] = _createElementVNode("label", {
                          class: "form-label small fw-semibold text-white mb-1",
                          for: "gameAdminTitleInput"
                        }, [
                          _createTextVNode("標題 "),
                          _createElementVNode("span", { class: "text-danger" }, "*")
                        ], -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "text",
                          id: "gameAdminTitleInput",
                          class: "form-control form-control-sm bg-dark border-secondary text-white",
                          maxlength: "100",
                          required: "",
                          placeholder: "例如：Mooncell Wiki - FGO 繁簡中文百科",
                          "onUpdate:modelValue": $event => ((_ctx.adminForm.title) = $event)
                        }, null, 8 /* PROPS */, _hoisted_29), [
                          [_vModelText, _ctx.adminForm.title]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_30, [
                        _cache[12] || (_cache[12] = _createElementVNode("label", {
                          class: "form-label small fw-semibold text-white mb-1",
                          for: "gameAdminUrlInput"
                        }, [
                          _createTextVNode("網址（須為 http:// 或 https://）"),
                          _createElementVNode("span", { class: "text-danger" }, "*")
                        ], -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "url",
                          id: "gameAdminUrlInput",
                          class: "form-control form-control-sm bg-dark border-secondary text-white",
                          maxlength: "2000",
                          required: "",
                          placeholder: "https://...",
                          "onUpdate:modelValue": $event => ((_ctx.adminForm.url) = $event)
                        }, null, 8 /* PROPS */, _hoisted_31), [
                          [_vModelText, _ctx.adminForm.url]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_32, [
                        _cache[13] || (_cache[13] = _createElementVNode("label", {
                          class: "form-label small fw-semibold text-white mb-1",
                          for: "gameAdminBadgeInput"
                        }, "徽章文字", -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "text",
                          id: "gameAdminBadgeInput",
                          class: "form-control form-control-sm bg-dark border-secondary text-white",
                          maxlength: "100",
                          placeholder: "例如：權威百科、Unity 遊戲",
                          "onUpdate:modelValue": $event => ((_ctx.adminForm.badge) = $event)
                        }, null, 8 /* PROPS */, _hoisted_33), [
                          [_vModelText, _ctx.adminForm.badge]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_34, [
                        _cache[14] || (_cache[14] = _createElementVNode("label", {
                          class: "form-label small fw-semibold text-white mb-1",
                          for: "gameAdminBadgeClassSelect"
                        }, "徽章樣式", -1 /* CACHED */)),
                        _createElementVNode("div", _hoisted_35, [
                          _withDirectives(_createElementVNode("select", {
                            id: "gameAdminBadgeClassSelect",
                            class: "form-select form-select-sm bg-dark border-secondary text-white",
                            "onUpdate:modelValue": $event => ((_ctx.adminForm.badgeClass) = $event)
                          }, [
                            (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.adminBadgeClassOptions, (opt) => {
                              return (_openBlock(), _createElementBlock("option", {
                                key: opt.value,
                                value: opt.value
                              }, _toDisplayString(opt.label) + " — " + _toDisplayString(opt.value), 9 /* TEXT, PROPS */, _hoisted_37))
                            }), 128 /* KEYED_FRAGMENT */))
                          ], 8 /* PROPS */, _hoisted_36), [
                            [_vModelSelect, _ctx.adminForm.badgeClass]
                          ]),
                          _createElementVNode("span", {
                            class: _normalizeClass(["badge flex-shrink-0", _ctx.adminForm.badgeClass || 'bg-warning text-dark'])
                          }, _toDisplayString(_ctx.adminForm.badge || '徽章預覽'), 3 /* TEXT, CLASS */)
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_38, [
                        _cache[15] || (_cache[15] = _createElementVNode("label", {
                          class: "form-label small fw-semibold text-white mb-1",
                          for: "gameAdminTagsInput"
                        }, "標籤（以逗號分隔，最多 20 個）", -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("input", {
                          type: "text",
                          id: "gameAdminTagsInput",
                          class: "form-control form-control-sm bg-dark border-secondary text-white",
                          placeholder: "例如：FGO, 中文百科, 素材規劃",
                          "onUpdate:modelValue": $event => ((_ctx.adminForm.tagsText) = $event)
                        }, null, 8 /* PROPS */, _hoisted_39), [
                          [_vModelText, _ctx.adminForm.tagsText]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_40, [
                        _cache[16] || (_cache[16] = _createElementVNode("label", {
                          class: "form-label small fw-semibold text-white mb-1",
                          for: "gameAdminDescInput"
                        }, "說明", -1 /* CACHED */)),
                        _withDirectives(_createElementVNode("textarea", {
                          id: "gameAdminDescInput",
                          class: "form-control form-control-sm bg-dark border-secondary text-white",
                          rows: "2",
                          maxlength: "500",
                          placeholder: "簡短說明工具或遊戲用途...",
                          "onUpdate:modelValue": $event => ((_ctx.adminForm.desc) = $event)
                        }, null, 8 /* PROPS */, _hoisted_41), [
                          [_vModelText, _ctx.adminForm.desc]
                        ])
                      ]),
                      _createElementVNode("div", _hoisted_42, [
                        _createElementVNode("div", _hoisted_43, [
                          _withDirectives(_createElementVNode("input", {
                            class: "form-check-input",
                            type: "checkbox",
                            id: "gameAdminOpenNewTab",
                            "onUpdate:modelValue": $event => ((_ctx.adminForm.openInNewTab) = $event)
                          }, null, 8 /* PROPS */, _hoisted_44), [
                            [_vModelCheckbox, _ctx.adminForm.openInNewTab]
                          ]),
                          _cache[17] || (_cache[17] = _createElementVNode("label", {
                            class: "form-check-label small text-white",
                            for: "gameAdminOpenNewTab"
                          }, "在新分頁開啟（禁止 iframe 嵌入的網站請勾選）", -1 /* CACHED */))
                        ]),
                        _createElementVNode("div", _hoisted_45, [
                          _createElementVNode("button", {
                            type: "button",
                            class: "btn btn-sm btn-outline-secondary rounded-pill px-3",
                            onClick: _ctx.cancelAdminForm
                          }, "取消", 8 /* PROPS */, _hoisted_46),
                          _createElementVNode("button", _hoisted_47, [
                            (_ctx.adminEditIndex >= 0)
                              ? (_openBlock(), _createElementBlock("span", _hoisted_48, "套用編輯"))
                              : (_openBlock(), _createElementBlock("span", _hoisted_49, "加入草稿"))
                          ])
                        ])
                      ])
                    ])
                  ], 40 /* PROPS, NEED_HYDRATION */, _hoisted_26)
                ]))
              : _createCommentVNode("v-if", true),
            (_ctx.adminDraft.length === 0)
              ? (_openBlock(), _createElementBlock("div", _hoisted_50, " 目前沒有預設卡片，可點擊「新增卡片」或「還原成程式檔預設」。 "))
              : (_openBlock(), _createElementBlock("div", _hoisted_51, [
                  (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.adminDraft, (card, idx) => {
                    return (_openBlock(), _createElementBlock("div", {
                      key: card._draftKey || card.id || idx,
                      class: _normalizeClass(["list-group-item bg-black text-white border-secondary d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 py-2 px-3", _ctx.adminEditIndex === idx ? 'border-warning' : ''])
                    }, [
                      _createElementVNode("div", _hoisted_52, [
                        _createElementVNode("div", _hoisted_53, [
                          _createElementVNode("span", _hoisted_54, "#" + _toDisplayString(idx + 1), 1 /* TEXT */),
                          _createElementVNode("span", {
                            class: _normalizeClass(["badge", card.badgeClass || 'bg-warning text-dark'])
                          }, _toDisplayString(card.badge || '未設徽章'), 3 /* TEXT, CLASS */),
                          (card.openInNewTab)
                            ? (_openBlock(), _createElementBlock("span", _hoisted_55, "新分頁"))
                            : _createCommentVNode("v-if", true),
                          _createElementVNode("span", _hoisted_56, _toDisplayString(card.title), 1 /* TEXT */)
                        ]),
                        _createElementVNode("div", {
                          class: "small text-white-50 text-truncate font-monospace",
                          title: card.url
                        }, _toDisplayString(card.url), 9 /* TEXT, PROPS */, _hoisted_57)
                      ]),
                      _createElementVNode("div", _hoisted_58, [
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-sm btn-outline-light",
                          title: "上移",
                          disabled: idx === 0 || _ctx.adminBusy,
                          onClick: $event => (_ctx.moveAdminCard(idx, -1))
                        }, [...(_cache[18] || (_cache[18] = [
                          _createElementVNode("i", { class: "bi bi-arrow-up" }, null, -1 /* CACHED */)
                        ]))], 8 /* PROPS */, _hoisted_59),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-sm btn-outline-light",
                          title: "下移",
                          disabled: idx === _ctx.adminDraft.length - 1 || _ctx.adminBusy,
                          onClick: $event => (_ctx.moveAdminCard(idx, 1))
                        }, [...(_cache[19] || (_cache[19] = [
                          _createElementVNode("i", { class: "bi bi-arrow-down" }, null, -1 /* CACHED */)
                        ]))], 8 /* PROPS */, _hoisted_60),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-sm btn-outline-warning",
                          title: "編輯",
                          disabled: _ctx.adminBusy,
                          onClick: $event => (_ctx.openAdminEditForm(idx))
                        }, [...(_cache[20] || (_cache[20] = [
                          _createElementVNode("i", { class: "bi bi-pencil" }, null, -1 /* CACHED */),
                          _createElementVNode("span", { class: "d-none d-sm-inline ms-1" }, "編輯", -1 /* CACHED */)
                        ]))], 8 /* PROPS */, _hoisted_61),
                        _createElementVNode("button", {
                          type: "button",
                          class: "btn btn-sm btn-outline-danger",
                          title: "刪除",
                          disabled: _ctx.adminBusy,
                          onClick: $event => (_ctx.deleteAdminCard(idx))
                        }, [...(_cache[21] || (_cache[21] = [
                          _createElementVNode("i", { class: "bi bi-trash" }, null, -1 /* CACHED */),
                          _createElementVNode("span", { class: "d-none d-sm-inline ms-1" }, "刪除", -1 /* CACHED */)
                        ]))], 8 /* PROPS */, _hoisted_62)
                      ])
                    ], 2 /* CLASS */))
                  }), 128 /* KEYED_FRAGMENT */))
                ])),
            (_ctx.exportContent)
              ? (_openBlock(), _createElementBlock("div", _hoisted_63, [
                  _createElementVNode("div", _hoisted_64, [
                    _createElementVNode("span", _hoisted_65, [
                      _cache[22] || (_cache[22] = _createElementVNode("i", { class: "bi bi-code-square me-1" }, null, -1 /* CACHED */)),
                      _createTextVNode("匯出檔案內容：" + _toDisplayString(_ctx.exportFilename), 1 /* TEXT */)
                    ]),
                    _createElementVNode("div", _hoisted_66, [
                      _createElementVNode("button", {
                        type: "button",
                        class: "btn btn-sm btn-outline-light rounded-pill px-3",
                        onClick: _ctx.copyExportContent
                      }, [...(_cache[23] || (_cache[23] = [
                        _createElementVNode("i", { class: "bi bi-clipboard me-1" }, null, -1 /* CACHED */),
                        _createTextVNode("複製 ", -1 /* CACHED */)
                      ]))], 8 /* PROPS */, _hoisted_67),
                      _createElementVNode("button", {
                        type: "button",
                        class: "btn btn-sm btn-info text-dark fw-semibold rounded-pill px-3",
                        onClick: _ctx.downloadExportContent
                      }, [...(_cache[24] || (_cache[24] = [
                        _createElementVNode("i", { class: "bi bi-download me-1" }, null, -1 /* CACHED */),
                        _createTextVNode("下載 ", -1 /* CACHED */)
                      ]))], 8 /* PROPS */, _hoisted_68),
                      _createElementVNode("button", {
                        type: "button",
                        class: "btn btn-sm btn-outline-secondary rounded-pill px-2",
                        onClick: $event => (_ctx.exportContent = '')
                      }, "關閉", 8 /* PROPS */, _hoisted_69)
                    ])
                  ]),
                  _createElementVNode("div", _hoisted_70, [
                    _createElementVNode("textarea", {
                      class: "form-control form-control-sm bg-dark text-light border-secondary font-monospace",
                      rows: "10",
                      readonly: "",
                      value: _ctx.exportContent
                    }, null, 8 /* PROPS */, _hoisted_71)
                  ])
                ]))
              : _createCommentVNode("v-if", true),
            _createElementVNode("div", _hoisted_72, [
              _createElementVNode("button", {
                type: "button",
                class: "btn btn-sm btn-outline-light rounded-pill px-3",
                disabled: _ctx.adminBusy,
                onClick: _ctx.exitAdminMode
              }, [...(_cache[25] || (_cache[25] = [
                _createElementVNode("i", { class: "bi bi-arrow-left me-1" }, null, -1 /* CACHED */),
                _createTextVNode("回到遊戲清單 ", -1 /* CACHED */)
              ]))], 8 /* PROPS */, _hoisted_73),
              _createElementVNode("div", _hoisted_74, [
                (_ctx.adminDirty)
                  ? (_openBlock(), _createElementBlock("span", _hoisted_75, [...(_cache[26] || (_cache[26] = [
                      _createElementVNode("i", { class: "bi bi-exclamation-circle me-1" }, null, -1 /* CACHED */),
                      _createTextVNode("有未儲存的變更 ", -1 /* CACHED */)
                    ]))]))
                  : _createCommentVNode("v-if", true),
                _createElementVNode("button", {
                  type: "button",
                  class: _normalizeClass(["btn btn-sm rounded-pill px-4", _ctx.adminDirty ? 'btn-warning text-dark fw-bold shadow' : 'btn-outline-light']),
                  disabled: _ctx.adminBusy,
                  onClick: _ctx.saveAdminDefaults
                }, [
                  _cache[27] || (_cache[27] = _createElementVNode("i", { class: "bi bi-cloud-check me-1" }, null, -1 /* CACHED */)),
                  (_ctx.adminBusy)
                    ? (_openBlock(), _createElementBlock("span", _hoisted_77, "處理中..."))
                    : (_ctx.adminDirty)
                      ? (_openBlock(), _createElementBlock("span", _hoisted_78, "儲存變更（有未儲存的變更）"))
                      : (_openBlock(), _createElementBlock("span", _hoisted_79, "儲存變更"))
                ], 10 /* CLASS, PROPS */, _hoisted_76)
              ])
            ])
          ]))
        : (_openBlock(), _createElementBlock("div", _hoisted_80, [
            _createElementVNode("div", _hoisted_81, [
              _createElementVNode("div", _hoisted_82, [
                _createElementVNode("div", _hoisted_83, [
                  _cache[29] || (_cache[29] = _createElementVNode("span", { class: "input-group-text bg-black border-secondary text-white-50" }, [
                    _createElementVNode("i", { class: "bi bi-search" })
                  ], -1 /* CACHED */)),
                  _withDirectives(_createElementVNode("input", {
                    type: "text",
                    id: "gameHubSearchInput",
                    class: "form-control bg-black border-secondary text-white",
                    placeholder: "搜尋遊戲名稱、Wiki 或功能關鍵字...",
                    "onUpdate:modelValue": $event => ((_ctx.keyword) = $event)
                  }, null, 8 /* PROPS */, _hoisted_84), [
                    [_vModelText, _ctx.keyword]
                  ])
                ])
              ]),
              _cache[30] || (_cache[30] = _createElementVNode("div", { class: "col-12 col-md-6 text-md-end text-white-50 small" }, [
                _createElementVNode("span", null, "點擊「在線開啟」直接在當前頁面操作，或點擊「跳轉原網頁」另開新分頁。")
              ], -1 /* CACHED */))
            ]),
            _createElementVNode("div", _hoisted_85, [
              (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_ctx.filteredGames, (game) => {
                return (_openBlock(), _createElementBlock("div", {
                  class: "col",
                  key: game.id
                }, [
                  _createElementVNode("div", _hoisted_86, [
                    _createElementVNode("div", _hoisted_87, [
                      _createElementVNode("div", _hoisted_88, [
                        _createElementVNode("span", {
                          class: _normalizeClass(["badge", game.badgeClass || 'bg-warning text-dark fw-bold'])
                        }, _toDisplayString(game.badge || '熱門工具'), 3 /* TEXT, CLASS */),
                        _cache[31] || (_cache[31] = _createElementVNode("span", { class: "small text-white-50" }, [
                          _createElementVNode("i", { class: "bi bi-controller fs-6 text-warning" })
                        ], -1 /* CACHED */))
                      ]),
                      _createElementVNode("h6", _hoisted_89, _toDisplayString(game.title), 1 /* TEXT */),
                      _createElementVNode("div", _hoisted_90, [
                        (_openBlock(true), _createElementBlock(_Fragment, null, _renderList((game.tags || []), (t) => {
                          return (_openBlock(), _createElementBlock("span", _hoisted_91, _toDisplayString(t), 1 /* TEXT */))
                        }), 256 /* UNKEYED_FRAGMENT */))
                      ]),
                      _createElementVNode("p", _hoisted_92, _toDisplayString(game.desc), 1 /* TEXT */),
                      _createElementVNode("div", _hoisted_93, [
                        (_ctx.isExternal(game))
                          ? (_openBlock(), _createElementBlock("button", {
                              key: 0,
                              class: "btn btn-sm btn-primary flex-grow-1 rounded-pill fw-semibold shadow-sm",
                              onClick: $event => (_ctx.openNewTab(game.url))
                            }, [...(_cache[32] || (_cache[32] = [
                              _createElementVNode("i", { class: "bi bi-box-arrow-up-right" }, null, -1 /* CACHED */),
                              _createTextVNode(" 開啟暢玩 ", -1 /* CACHED */)
                            ]))], 8 /* PROPS */, _hoisted_94))
                          : (_openBlock(), _createElementBlock(_Fragment, { key: 1 }, [
                              _createElementVNode("button", {
                                class: "btn btn-sm btn-primary flex-grow-1 rounded-pill fw-semibold shadow-sm text-nowrap wl-game-btn-open",
                                onClick: $event => (_ctx.openInline(game))
                              }, [...(_cache[33] || (_cache[33] = [
                                _createElementVNode("i", { class: "bi bi-window-fullscreen me-1" }, null, -1 /* CACHED */),
                                _createTextVNode(" 在線開啟 ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_95),
                              _createElementVNode("button", {
                                class: "btn btn-sm btn-outline-info rounded-pill text-nowrap wl-game-btn-jump",
                                onClick: $event => (_ctx.openNewTab(game.url)),
                                title: "另開新分頁跳轉原網頁"
                              }, [...(_cache[34] || (_cache[34] = [
                                _createElementVNode("i", { class: "bi bi-box-arrow-up-right" }, null, -1 /* CACHED */),
                                _createTextVNode(" 跳轉 ", -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_96)
                            ], 64 /* STABLE_FRAGMENT */)),
                        _createElementVNode("button", {
                          class: "btn btn-sm btn-outline-danger rounded-pill px-2",
                          onClick: $event => (_ctx.removeGame(game)),
                          title: game.isCustom ? '刪除自定義卡片' : '移除此預設卡片'
                        }, [...(_cache[35] || (_cache[35] = [
                          _createElementVNode("i", { class: "bi bi-trash" }, null, -1 /* CACHED */)
                        ]))], 8 /* PROPS */, _hoisted_97)
                      ])
                    ])
                  ])
                ]))
              }), 128 /* KEYED_FRAGMENT */)),
              _createElementVNode("div", _hoisted_98, [
                _createElementVNode("div", {
                  class: "card h-100 border border-secondary border-opacity-50 shadow-sm rounded-3 d-flex flex-column align-items-center justify-content-center p-4 text-center cursor-pointer wl-game-add-card",
                  onClick: _ctx.openAddForm,
                  title: "點擊新增您喜愛的遊戲攻略或資料庫"
                }, [...(_cache[36] || (_cache[36] = [
                  _createElementVNode("i", { class: "bi bi-plus-circle-dotted fs-1 text-warning mb-2 opacity-75" }, null, -1 /* CACHED */),
                  _createElementVNode("h6", { class: "fw-bold text-white mb-1" }, "新增自定義遊戲 / Wiki", -1 /* CACHED */),
                  _createElementVNode("p", { class: "small text-white-50 mb-0 wl-game-add-desc" }, "可自訂加入任何遊戲 Wiki 百科、素材工具或地圖", -1 /* CACHED */)
                ]))], 8 /* PROPS */, _hoisted_99)
              ])
            ])
          ]))
    ])
  ], 64 /* STABLE_FRAGMENT */))
}
})(window.Vue);
