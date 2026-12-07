// ================================================================
//  js/chat.js — 发言系统 (JS-3)
//  聊天消息显示、发言对话框、系统消息广播、观众名称管理
//  依赖: network.js (sendToPeer, peerConn)
// ================================================================

    //  JS-3：发言系统
    // ================================================================
    const chatSystemLog = document.getElementById('chat-system-log');
    const chatPlayerLog = document.getElementById('chat-player-log');
    const speakOverlay = document.getElementById('speak-dialog-overlay');
    const speakInput = document.getElementById('speak-dialog-input');
    const speakTitle = document.getElementById('speak-dialog-title');
    let activeSpeakPlayer = null;

    function getPlayerName(playerId) {
      if (playerId === '0') return getSpectatorDisplayName();
      const zone = document.querySelector(`.player-zone[data-player="${playerId}"]`);
      const input = zone?.querySelector('.player-name-input');
      const name = input?.value.trim();
      return name || (playerId === '1' ? '玩家一' : '玩家二');
    }

    // ================================================================
    //  新消息提示：用户往上翻着看时不要抢滚动，改为提示「N 条新消息」
    // ================================================================
    const NEAR_BOTTOM_PX = 48;

    function _nearBottom(el) {
      if (!el) return true;
      return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
    }

    /** 未读提示按钮（悬浮在消息列表下沿，不占标题栏） */
    function _unreadBtn(container) {
      if (!container) return null;
      if (container._unreadBtn) return container._unreadBtn;
      const section = container.closest('.chat-section');
      if (!section) return null;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chat-unread';
      btn.hidden = true;
      btn.innerHTML = '<span class="chat-unread__arrow">↓</span><b>0</b> 条新消息';
      btn.title = '点击查看最新消息';
      btn.addEventListener('click', function () {
        container.scrollTop = container.scrollHeight;
        _clearUnread(container);
      });
      section.appendChild(btn);
      container._unreadBtn = btn;
      // 用户自己拉到底 → 清零
      if (!container._unreadBound) {
        container._unreadBound = true;
        container.addEventListener('scroll', function () {
          if (_nearBottom(container)) _clearUnread(container);
        });
      }
      return btn;
    }

    function _clearUnread(container) {
      if (!container) return;
      container._unread = 0;
      const btn = container._unreadBtn;
      if (btn) btn.hidden = true;
    }

    function _bumpUnread(container) {
      const btn = _unreadBtn(container);
      if (!btn) return;
      container._unread = (container._unread || 0) + 1;
      const num = btn.querySelector('b');
      if (num) num.textContent = String(container._unread);
      btn.hidden = false;
    }

    /** 追加消息：贴底时自动滚到底，否则只累计「新消息」条数 */
    function _appendToLog(container, node) {
      if (!container) return;
      const stick = _nearBottom(container);
      container.appendChild(node);
      if (stick) {
        container.scrollTop = container.scrollHeight;
        _clearUnread(container);
      } else {
        _bumpUnread(container);
      }
    }

    // 两个消息区各预建一个「N 条新消息」按钮（默认隐藏）
    _unreadBtn(chatSystemLog);
    _unreadBtn(chatPlayerLog);

    function addChatMessage(playerId, text, senderName) {
      const trimmed = text.trim();
      if (!trimmed) return;

      const bubble = document.createElement('div');
      bubble.className = `chat-bubble chat-bubble--player${playerId}`;
      const speaker = document.createElement('span');
      speaker.className = 'chat-speaker';
      speaker.textContent = `${senderName || getPlayerName(playerId)}：`;
      bubble.appendChild(speaker);
      bubble.appendChild(document.createTextNode(trimmed));
      _appendToLog(chatPlayerLog, bubble);
    }

    function addSystemChatMessage(text, food, poolInfo, opts) {
      if (!chatSystemLog) return;
      try {
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble chat-bubble--system';
        // 「展示的秘密」：整条换个底色，一眼能看出是被揭晓的秘密
        if (opts && opts.secret) bubble.classList.add('chat-bubble--secret');
        // 展示动画：锁打开 → 弹一张卡 → 2 秒后消失
        if (opts && opts.secretInfo && typeof Secret !== 'undefined' && Secret.playRevealAnim) {
          Secret.playRevealAnim(opts.secretInfo);
        }
        // 将「卡牌名」包裹为可悬浮的高亮标签，其余文本做 HTML 转义
        bubble.innerHTML = escapeHTML(text).replace(/「(.+?)」/g, '<span class="chat-card-name">$1</span>');
        // 隐藏备注（食材/佳肴的真实效果）：挂到同名卡牌标签上，不展示内容
        if (food && food.name) {
          const foodJson = JSON.stringify(food);
          bubble.querySelectorAll('.chat-card-name').forEach(sp => {
            if (sp.textContent === food.name) sp.dataset.food = foodJson;
          });
        }
        // 随机池：名字单独标记，悬浮时展示池内随机项而不是卡牌
        if (poolInfo && poolInfo.name) {
          const poolJson = JSON.stringify(poolInfo);
          bubble.querySelectorAll('.chat-card-name').forEach(sp => {
            if (sp.textContent === poolInfo.name) { sp.dataset.rpPool = poolJson; sp.classList.add('chat-card-name--pool'); }
          });
          // 骰到的随机项：也单独标记，悬浮时显示「随机项」+ 它在池里的权重与概率
          if (poolInfo.result) {
            const itemJson = JSON.stringify({
              pool: poolInfo.name,
              text: poolInfo.result,
              weight: poolInfo.weight,
              total: poolInfo.total,
              pct: poolInfo.pct,
              items: poolInfo.items || []
            });
            bubble.querySelectorAll('.chat-card-name').forEach(sp => {
              if (sp.dataset.rpPool || sp.dataset.rpItem) return;
              if (sp.textContent === poolInfo.result) {
                sp.dataset.rpItem = itemJson;
                sp.classList.add('chat-card-name--rp-item');
              }
            });
          }
        }
        _appendToLog(chatSystemLog, bubble);
      } catch (e) {
        console.error('[SysMsg] 添加系统消息失败:', e);
      }
    }

    // ================================================================
    //  消息分组机制：将卡牌使用后的多条效果消息整合为可展开/收缩的组
    // ================================================================
    let _msgGroup = null; // { mainMsg, oppMainMsg, food, subMsgs: [], oppSubMsgs: [] }

    /** 开始消息分组：主消息 + 后续 broadcast 的消息成为子条目
     *  @param {string} mainMsg 本机可见的主消息
     *  @param {object|null} food 隐藏备注
     *  @param {string} [oppMainMsg] 对手可见的主消息（默认同 mainMsg）
     */
    function startMessageGroup(mainMsg, food, oppMainMsg) {
      _msgGroup = { mainMsg, oppMainMsg: oppMainMsg || mainMsg, food: food || null, subMsgs: [], oppSubMsgs: [] };
    }

    /** 结束消息分组：渲染为一条可展开的系统消息，并同步给对方 */
    function endMessageGroup() {
      if (!_msgGroup) return;
      const group = _msgGroup;
      _msgGroup = null;
      // 撤销功能：登记本步的标题与明细（作为撤销提示的展开内容；同时存对手可见版）
      if (window.Undo && Undo.noteMessage) Undo.noteMessage(group.mainMsg, group.subMsgs, { title: group.oppMainMsg, items: group.oppSubMsgs });
      if (group.subMsgs.length === 0) {
        addSystemChatMessage(group.mainMsg, group.food);
        // 无子消息也需同步给对方
        if (!isSoloMode && typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
          sendToPeer({ type: 'sysmsg', text: group.oppMainMsg, food: group.food || undefined });
        }
        return;
      }
      _renderGroupedMessage(group);
      // 联机同步：将分组消息发给对方（主消息与子条目都可能已脱敏）
      if (!isSoloMode && typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'sysmsg-group', mainMsg: group.oppMainMsg, subMsgs: group.oppSubMsgs, food: group.food || undefined });
      }
    }

    function _renderGroupedMessage(group) {
      if (!chatSystemLog) return;
      try {
        const wrapper = document.createElement('div');
        wrapper.className = 'chat-bubble chat-bubble--system chat-bubble--group';

        // 主行：主消息 + 展开/收缩箭头
        const mainRow = document.createElement('div');
        mainRow.className = 'chat-group-main';
        const toggle = document.createElement('span');
        toggle.className = 'chat-group-toggle';
        toggle.textContent = '▼';  // 默认展开
        toggle.title = '点击收缩效果详情';
        mainRow.appendChild(toggle);

        const mainText = document.createElement('span');
        mainText.className = 'chat-group-text';
        mainText.innerHTML = escapeHTML(group.mainMsg).replace(/「(.+?)」/g, '<span class="chat-card-name">$1</span>');
        // 隐藏备注（食材/佳肴效果）挂到同名卡牌标签上
        if (group.food && group.food.name) {
          const foodJson = JSON.stringify(group.food);
          mainText.querySelectorAll('.chat-card-name').forEach(sp => {
            if (sp.textContent === group.food.name) sp.dataset.food = foodJson;
          });
        }
        mainRow.appendChild(mainText);
        wrapper.appendChild(mainRow);

        // 子消息列表（默认展开）
        const subList = document.createElement('div');
        subList.className = 'chat-group-subs';
        subList.hidden = false;
        for (const subMsg of group.subMsgs) {
          const subItem = document.createElement('div');
          subItem.className = 'chat-group-sub';
          subItem.textContent = subMsg;
          subList.appendChild(subItem);
        }
        wrapper.appendChild(subList);

        // 点击切换展开/收缩
        mainRow.addEventListener('click', () => {
          const collapsed = subList.hidden;
          subList.hidden = !collapsed;
          toggle.textContent = collapsed ? '▼' : '▶';
          chatSystemLog.scrollTop = chatSystemLog.scrollHeight;
        });

        _appendToLog(chatSystemLog, wrapper);
      } catch (e) {
        console.error('[SysMsg] 渲染分组消息失败:', e);
      }
    }

    /**
     * 操作者本地的醒目提示（只显示在操作者屏幕上，几秒后自动消失）
     * @param {string} title 主标题
     * @param {string} [detail] 明细文字
     */
    function showActionToast(title, detail) {
      try {
        const el = document.createElement('div');
        el.className = 'action-toast';
        const t = document.createElement('div');
        t.className = 'action-toast__title';
        t.textContent = title;
        el.appendChild(t);
        if (detail) {
          const d = document.createElement('div');
          d.className = 'action-toast__detail';
          d.textContent = detail;
          el.appendChild(d);
        }
        document.body.appendChild(el);
        // 入场动画：用定时器而非 requestAnimationFrame（后台标签页里 rAF 不会触发）
        setTimeout(() => el.classList.add('action-toast--in'), 20);
        setTimeout(() => {
          el.classList.remove('action-toast--in');
          setTimeout(() => el.remove(), 420);
        }, 2800);
      } catch (e) {
        console.error('[Toast] 显示本地提示失败:', e);
      }
    }

    /* 系统消息：本地显示 + 同步给对方（单人模式仅本地） */
    function broadcastSystemMsg(msg, food, extra) {
      console.log('[SysMsg]', msg);
      var poolInfo = extra && extra.poolInfo;
      var secretFlag = !!(extra && extra.secret);
      var secretInfo = (extra && extra.secretInfo) || null;
      // oppText：对手看到的版本（默认与本机相同）。用于「本机可见细节、对手只见结论」的消息
      var oppText = (extra && extra.oppText) || null;
      // 如果处于消息分组中，收集为子消息（由 endMessageGroup 统一同步，不单独发送）
      if (_msgGroup) {
        // 分组内的子条目不再重复「【系统】」前缀（标题行已带）
        const sub = String(msg).replace(/^【系统】\s*/, '');
        _msgGroup.subMsgs.push(sub);
        _msgGroup.oppSubMsgs.push(String(oppText || msg).replace(/^【系统】\s*/, ''));
        return;
      }
      // 联机：同步给对方
      if (!isSoloMode && typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'sysmsg', text: oppText || msg, food: food || undefined, poolInfo: poolInfo || undefined, secret: secretFlag || undefined, secretInfo: secretInfo || undefined });
      }
      // 撤销功能：登记本步的描述（永远记本机的完整版，对手段用脱敏版）
      if (window.Undo && Undo.noteMessage) Undo.noteMessage(msg, null, oppText ? { title: oppText } : null);
      addSystemChatMessage(msg, food, poolInfo, secretFlag ? { secret: true, secretInfo: secretInfo } : null);
    }

    function openSpeakDialog(playerId) {
      activeSpeakPlayer = playerId;
      speakTitle.textContent = `${getPlayerName(playerId)} 发言`;
      speakInput.value = '';
      speakOverlay.hidden = false;
      speakInput.focus();
    }

    function closeSpeakDialog() {
      speakOverlay.hidden = true;
      activeSpeakPlayer = null;
      speakInput.value = '';
    }

    function confirmSpeak() {
      if (!activeSpeakPlayer) return;
      const text = speakInput.value.trim();
      if (!text) { closeSpeakDialog(); return; }
      // 发言统一走服务器：服务器打码后回显，自己和对方看到的都是打码后的内容
      // 注：isConnected 只在进房间后才挂到 window，必须带 typeof 守卫
      if (typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({
          type: 'chat',
          playerId: activeSpeakPlayer,
          text,
          senderName: getPlayerName(activeSpeakPlayer),
        });
      } else {
        addChatMessage(activeSpeakPlayer, text);
      }
      closeSpeakDialog();
    }

    /* 统一发言按钮 */
    document.getElementById('btn-speak-unified').addEventListener('click', () => {
      const speaker = localPlayerId || '1';
      openSpeakDialog(speaker);
    });

    /* 电脑端：聊天大厅底部的输入框 + 发送（回车也能发） */
    const inlineChatInput = document.getElementById('chat-inline-input');
    const inlineChatSend = document.getElementById('chat-inline-send');
    function sendInlineChat() {
      if (!inlineChatInput) return;
      const text = inlineChatInput.value.trim();
      if (!text) return;
      const speaker = localPlayerId || '1';
      // 与「发言」按钮同一条链路：走服务器打码后回显（isConnected 只在进房后才存在，带 typeof 守卫）
      if (typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({
          type: 'chat',
          playerId: speaker,
          text,
          senderName: getPlayerName(speaker),
        });
      } else {
        addChatMessage(speaker, text);
      }
      inlineChatInput.value = '';
      inlineChatInput.focus();
    }
    if (inlineChatInput && inlineChatSend) {
      inlineChatSend.addEventListener('click', sendInlineChat);
      inlineChatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); sendInlineChat(); }
      });
    }

    /* 观众名称输入框变化 → 更新 getSpectatorName */
    let spectatorCustomName = '';
    const specNameInput = document.getElementById('spectator-name-input');
    if (specNameInput) {
      specNameInput.addEventListener('input', () => {
        spectatorCustomName = specNameInput.value.trim();
      });
      specNameInput.addEventListener('change', () => {
        const name = specNameInput.value.trim();
        spectatorCustomName = name;
        if (isConnected() && isSpectator) {
          sendToPeer({ type: 'spec-name', name });
        }
      });
    }

    function getSpectatorDisplayName() {
      if (spectatorCustomName) return spectatorCustomName;
      return `观众${spectatorNameCounter || 1}`;
    }

    /** 外部设置观众显示名（进入观战时默认为登录昵称） */
    window.setSpectatorDisplayName = function(name) {
      spectatorCustomName = (name || '').trim();
      if (specNameInput && !specNameInput.value.trim() && spectatorCustomName) specNameInput.value = spectatorCustomName;
    };

    document.getElementById('speak-dialog-cancel').addEventListener('click', closeSpeakDialog);
    document.getElementById('speak-dialog-confirm').addEventListener('click', confirmSpeak);

    speakInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        confirmSpeak();
      }
      if (e.key === 'Escape') closeSpeakDialog();
    });

    // ================================================================
