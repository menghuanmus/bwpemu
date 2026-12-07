// ================================================================
//  js/card-deck.js — 牌库与手牌系统 (JS-5)
//  牌库管理、手牌操作、抽牌/弃置/使用、牌库分组视图、占卜系统、随机灵咒
//  依赖: CardDB, network.js, game-core.js (createEffectItem等)
// ================================================================

    //  JS-5：牌库/手牌系统
    // ================================================================
    let cardIdCounter = 0;

    /** 根据当前所有卡牌更新 cardIdCounter，避免导入后ID冲突 */
    function updateCardIdCounter() {
      let maxId = 0;
      ['1', '2'].forEach(pid => {
        const st = getPlayerCardState(pid);
        [st.deck, st.hand, st.grave || []].forEach(arr => {
          (arr || []).forEach(c => { if (c && typeof c.id === 'number' && c.id > maxId) maxId = c.id; });
        });
      });
      cardIdCounter = Math.max(cardIdCounter, maxId);
    }

    const playerCards = {
      '1': { deck: [], hand: [], grave: [] },
      '2': { deck: [], hand: [], grave: [] },
    };

    // 玩家通过占卜揭示的对方卡牌ID（仅本地追踪，不同步）
    // { viewerPlayerId: Set of card ids }
    const playerRevealedCards = {
      '1': new Set(),
      '2': new Set(),
    };

    // 玩家通过命运抉择揭示的对方卡牌ID
    const playerFateRevealedCards = {
      '1': new Set(),
      '2': new Set(),
    };

    // 手牌展示状态（展示机制）：{ playerId: Set<cardId> }
    const playerHandShows = {
      '1': new Set(),
      '2': new Set(),
    };

    /** 获取当前查看者ID */
    function getViewerPlayerId() {
      if (typeof isSpectator !== 'undefined' && isSpectator) return '0';
      if (typeof localPlayerId !== 'undefined' && localPlayerId && localPlayerId !== '0') {
        return localPlayerId;
      }
      return '1';
    }

    /** 当前查看的牌库/手牌是否属于自己 */
    function isViewingOwnCards(playerId) {
      if (typeof isSoloMode !== 'undefined' && isSoloMode) return true;
      return String(playerId) === String(getViewerPlayerId());
    }

    const cardTextOverlay = document.getElementById('card-text-dialog-overlay');
    const cardTextTitle = document.getElementById('card-text-dialog-title');
    const cardTextInput = document.getElementById('card-text-dialog-input');
    const cardListOverlay = document.getElementById('card-list-dialog-overlay');
    const cardListTitle = document.getElementById('card-list-dialog-title');
    const cardListBody = document.getElementById('card-list-dialog-body');
    const cardListBreakdownBtn = document.getElementById('card-list-breakdown-btn');
    const deckMoveListBtn = document.getElementById('card-list-deck-move-btn');
    const deckMoveOverlay = document.getElementById('deck-move-overlay');
    const deckMoveBody = document.getElementById('deck-move-body');
    const deckMoveConfirmBtn = document.getElementById('deck-move-confirm');
    const deckBreakdownPanel = document.getElementById('deck-breakdown-panel');
    const deckBreakdownTitle = document.getElementById('deck-breakdown-title');
    const deckBreakdownBody = document.getElementById('deck-breakdown-body');
    const deckBreakdownClose = document.getElementById('deck-breakdown-close');
    const deckBreakdownToggles = document.getElementById('deck-breakdown-toggles');
    const deckBreakdownClearBtn = document.getElementById('deck-breakdown-clear-btn');

    let cardTextContext = null;
    let cardListContext = null;

    function getPlayerZone(playerId) {
      return document.querySelector(`.player-zone[data-player="${playerId}"]`);
    }

    function getPlayerCardState(playerId) {
      return playerCards[playerId];
    }

    function createCard(name) {
      return { id: ++cardIdCounter, name: name.trim(), curses: [] };
    }

    /** 牌面列表显示名：分化牌加「协战*」前缀（系统消息里不加） */
    function _displayCardName(name) {
      return (window.Bond && Bond.displayName) ? Bond.displayName(name) : name;
    }

    function shuffleCards(cards) {
      for (let i = cards.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
      return cards;
    }

    function parseCardLines(text) {
      const out = [];
      String(text || '').split(/\r?\n/).forEach(line => {
        const s = line.trim();
        if (!s) return;
        // 整行就是【式神名】区段标记（标记之后各行/牌归它）
        const sec = s.match(/^【(.+)】$/);
        if (sec) { out.push(s); return; }
        // 行首带【式神名】且同行也要导牌，例如：【式神A】11 2  33
        const head = s.match(/^【(.+)】\s*(.*)$/);
        if (head) {
          out.push('【' + head[1] + '】');
          if (head[2].trim()) out.push(...head[2].trim().split(/\s+/));
          return;
        }
        // 普通行：空格分隔多张牌（无论多少空格都算一个分隔），换行即下一行
        out.push(...s.split(/\s+/));
      });
      return out;
    }

    /** 手牌/牌库计数按钮文案：手机端有牌时两行（括号+数字在下排） */
    function _setCountBtnText(btn, label, count) {
      if (!btn) return;
      const isMobile = window.matchMedia('(max-width: 768px)').matches;
      if (isMobile && count > 0) {
        btn.innerHTML = label + '<br>（' + count + '）';
      } else {
        btn.textContent = count > 0 ? label + '（' + count + '）' : label;
      }
    }

    function updateDeckButtons(playerId) {
      const zone = getPlayerZone(playerId);
      if (!zone) return;
      const spec = (typeof isSpectator !== 'undefined' && isSpectator);
      const own = (typeof isMyZone === 'function') ? isMyZone(playerId) : true;
      const { deck, hand } = getPlayerCardState(playerId);
      const drawBtn = zone.querySelector('.btn-deck[data-action="draw"]');
      const handBtn = zone.querySelector('.btn-deck[data-action="hand"]');
      const deckBtn = zone.querySelector('.btn-deck[data-action="deck"]');
      const shuffleBtn = zone.querySelector('.btn-deck[data-action="shuffle-deck"]');
      const addHandBtn = zone.querySelector('.btn-deck[data-action="add-hand"]');
      const addDeckBtn = zone.querySelector('.btn-deck[data-action="add-deck"]');
      const importBtn = zone.querySelector('.btn-deck[data-action="import-deck"]');
      // 非己方区域：禁用所有操作按钮，仅保留查看
      const lockActions = spec || !own;
      if (drawBtn)     drawBtn.disabled     = lockActions || deck.length === 0;
      if (shuffleBtn)  shuffleBtn.disabled  = lockActions || deck.length === 0;
      if (addHandBtn)  addHandBtn.disabled  = lockActions;
      if (addDeckBtn)  addDeckBtn.disabled  = lockActions;
      if (importBtn)   importBtn.disabled   = lockActions;
      // 启悟区按钮：观众也可点开查看（只读），操作按钮仅本人
      const oracleBtn = zone.querySelector('.btn-deck--oracle');
      if (oracleBtn) {
        oracleBtn.disabled = lockActions && !spec;
        const oracleCount = (typeof oracleHands !== 'undefined' && oracleHands && Array.isArray(oracleHands[playerId])) ? oracleHands[playerId].length : 0;
        const isMobile = window.matchMedia('(max-width: 768px)').matches;
        if (isMobile) {
          // 手机端：0 张显示“启悟区”，>0 显示“启悟”，数量在第二排
          if (oracleCount > 0) oracleBtn.innerHTML = '启悟<br>（' + oracleCount + '）';
          else oracleBtn.textContent = '启悟区';
        } else {
          oracleBtn.textContent = oracleCount > 0 ? '✨ 启悟区（' + oracleCount + '）' : '✨ 启悟区';
        }
      }
      if (handBtn) {
        _setCountBtnText(handBtn, '手牌', hand.length);
      }
      if (deckBtn) {
        _setCountBtnText(deckBtn, '牌库', deck.length);
      }
    }

    function updateAllDeckButtons() {
      updateDeckButtons('1');
      updateDeckButtons('2');
    }

    function openCardTextDialog({ title, placeholder, multiline, onConfirm, hideQuantity, showLevel, deckPlacement, priorityOption, priceOption, rawQuantity, showHelp }) {
      cardTextContext = { onConfirm, deckPlacement: !!deckPlacement, rawQuantity: !!rawQuantity };
      cardTextTitle.textContent = title;
      cardTextInput.value = '';
      cardTextInput.placeholder = placeholder;
      cardTextInput.rows = multiline ? 6 : 2;
      cardTextOverlay.hidden = false;
      document.getElementById('card-text-dialog-quantity').value = '1';
      // 隐藏/显示置入数量行
      const qtyRow = document.querySelector('.card-text-quantity-row');
      if (qtyRow) qtyRow.style.display = hideQuantity ? 'none' : '';
      // 隐藏/显示商品等级行
      const levelRow = document.querySelector('.card-text-level-row');
      if (levelRow) levelRow.hidden = !showLevel;
      const levelEl = document.getElementById('card-text-dialog-level');
      if (levelEl) levelEl.value = '1';
      // 隐藏/显示"下次刷新必出"勾选行（仅商店添加商品使用）
      const priorityRow = document.getElementById('card-text-priority-row');
      if (priorityRow) priorityRow.hidden = !priorityOption;
      const priorityCheck = document.getElementById('card-text-priority-check');
      if (priorityCheck) priorityCheck.checked = false;
      // 隐藏/显示"商品价格"行（仅商店添加商品使用）
      const priceRow = document.getElementById('card-text-price-row');
      if (priceRow) priceRow.hidden = !priceOption;
      const priceEl = document.getElementById('card-text-dialog-price');
      if (priceEl) priceEl.value = '0';
      // 商店添加商品：数量支持 -1=无限，显示提示字
      const qtyHint = document.getElementById('card-text-qty-hint');
      if (qtyHint) qtyHint.hidden = !rawQuantity;
      // 置入牌库模式：隐藏 确定/取消，显示三个放置按钮
      const actionsRow = document.getElementById('card-text-dialog-actions');
      const placementRow = document.getElementById('card-text-placement-row');
      if (actionsRow) actionsRow.hidden = !!deckPlacement;
      if (placementRow) placementRow.hidden = !deckPlacement;
      // 导入模式才显示「导入格式」说明按钮
      const helpBtn = document.getElementById('card-text-help-btn');
      if (helpBtn) helpBtn.hidden = !showHelp;
      cardTextInput.focus();
    }

    function closeCardTextDialog() {
      cardTextOverlay.hidden = true;
      cardTextContext = null;
      cardTextInput.value = '';
      // 恢复置入数量行可见性
      const qtyRow = document.querySelector('.card-text-quantity-row');
      if (qtyRow) qtyRow.style.display = '';
      const levelRow = document.querySelector('.card-text-level-row');
      if (levelRow) levelRow.hidden = true;
      // 恢复 确定/取消 按钮行
      const actionsRow = document.getElementById('card-text-dialog-actions');
      const placementRow = document.getElementById('card-text-placement-row');
      if (actionsRow) actionsRow.hidden = false;
      if (placementRow) placementRow.hidden = true;
      // 隐藏"下次刷新必出"勾选行并取消勾选
      const priorityRow = document.getElementById('card-text-priority-row');
      if (priorityRow) priorityRow.hidden = true;
      const priorityCheck = document.getElementById('card-text-priority-check');
      if (priorityCheck) priorityCheck.checked = false;
      // 隐藏"商品价格"行
      const priceRow = document.getElementById('card-text-price-row');
      if (priceRow) priceRow.hidden = true;
      // 隐藏"-1则库存无限"提示字
      const qtyHint = document.getElementById('card-text-qty-hint');
      if (qtyHint) qtyHint.hidden = true;
    }

    function confirmCardTextDialog() {
      if (!cardTextContext) return;
      const value = cardTextInput.value;
      const qtyEl = document.getElementById('card-text-dialog-quantity');
      let qty;
      if (cardTextContext.rawQuantity) {
        qty = qtyEl ? qtyEl.value : '1';   // 原始值，由商店逻辑解析（-1=无限等）
      } else {
        qty = parseInt(qtyEl ? qtyEl.value : '1', 10);
        if (isNaN(qty) || qty < 1) qty = 1;
      }
      const levelEl = document.getElementById('card-text-dialog-level');
      let level = parseInt(levelEl ? levelEl.value : '1', 10);
      if (level !== 1 && level !== 2 && level !== 3) level = 1;
      const priorityCheck = document.getElementById('card-text-priority-check');
      const priority = !!(priorityCheck && priorityCheck.checked);
      const priceEl = document.getElementById('card-text-dialog-price');
      let price = parseInt(priceEl ? priceEl.value : '0', 10);
      if (isNaN(price) || price < 0) price = 0;
      cardTextContext.onConfirm(value, qty, level, priority, price);
      closeCardTextDialog();
    }

    function renderHandList(playerId) {
      try {
      let { hand } = getPlayerCardState(playerId);
      hand = (hand || []).filter(c => c && typeof c === 'object');
      getPlayerCardState(playerId).hand = hand;
      // 展示状态清理：已离开手牌的展示自动失效并同步
      if (playerHandShows[playerId] && playerHandShows[playerId].size) {
        const handIds = new Set(hand.map(c => c.id));
        let changed = false;
        playerHandShows[playerId].forEach(id => { if (!handIds.has(id)) { playerHandShows[playerId].delete(id); changed = true; } });
        if (changed && typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
          sendToPeer({ type: 'hand-shown', playerId, cardIds: [...playerHandShows[playerId]] });
        }
      }
      cardListBody.innerHTML = '';
      document.getElementById('deck-summary-header').hidden = true; // 隐藏牌库汇总
      if (!hand || !hand.length) {
        const empty = document.createElement('div');
        empty.className = 'card-list-empty';
        empty.textContent = '手牌为空';
        cardListBody.appendChild(empty);
        return;
      }
      const ownCards = isViewingOwnCards(playerId);
      const specView = (typeof isSpectator !== 'undefined' && isSpectator);
      hand.forEach((card, idx) => {
        if (!card || typeof card !== 'object') return;
        let stackCtl = null;   // 本行的「− 堆叠：n/max +」控件（管理窗改完后用它就地刷新）
        const item = document.createElement('div');
        item.className = 'card-list-item';
        const info = document.createElement('div');
        info.className = 'card-list-item__info';
        // 展示机制：该手牌是否被展示（手动展示 ∪ 带蚀印，两者任一即算已展示）
        const sealReveal = (typeof BlessSeal !== 'undefined' && BlessSeal.hasSeal) ? BlessSeal.hasSeal(card) : false;
        const isShown = !!(playerHandShows[playerId] && playerHandShows[playerId].has(card.id));
        const shownNow = isShown || sealReveal;   // 渲染可见性用
        // 查看对手手牌：隐藏灵咒数据（观众/被展示的牌可见全部内容）
        if ((ownCards || specView || shownNow) && card.curses && card.curses.length) {
          info.dataset.cardCurses = JSON.stringify(card.curses);
        }
        // 加护/蚀印标记：可见时供悬浮窗读取（按效果分组，同效果带 ×N）
        const cardMarks = (typeof BlessSeal !== 'undefined' && BlessSeal.markGroups) ? BlessSeal.markGroups(card) : [];
        if (cardMarks.length && (ownCards || specView || shownNow)) {
          info.dataset.cardMarks = JSON.stringify(cardMarks);
        }
        const name = document.createElement('span');
        name.className = 'card-list-item__name';
        if (ownCards || specView || shownNow) {
          name.textContent = _displayCardName(card.name || '(未命名)');
          // 食材牌/佳肴：存储数据供浮窗显示
          if (card._food) {
            name.dataset.food = JSON.stringify(card);
          }
        } else {
          name.textContent = '未知';
          name.style.color = 'var(--text-muted, #888)';
        }
        info.appendChild(name);
        // 堆叠层数：自己 = 「− 堆叠：n/max +」可调；对手被展示的牌 = 只读文本（§6 #7）
        const handCanEdit = ownCards && !specView;
        const handCanSee = ownCards || specView || shownNow;
        if (handCanSee && typeof window.StackManage === 'object'
            && window.StackManage.limitOf(playerId, card, handCanEdit) > 0) {
          stackCtl = window.StackManage.buildInline(playerId, card, handCanEdit, function () {
            if (stackCtl && stackCtl.__stackRefresh) stackCtl.__stackRefresh();
          });
          info.appendChild(stackCtl);
        } else if ((ownCards || specView) && card._stack && card._maxStack) {
          // 兼容：StackManage 未加载时退回旧文本
          const stackSpan = document.createElement('span');
          stackSpan.style.cssText = 'font-size:13px;color:#c0a860;margin-left:4px;white-space:nowrap;';
          stackSpan.textContent = '堆叠：' + card._stack + '/' + card._maxStack;
          info.appendChild(stackSpan);
        }
        // 灵咒标签 + 展示徽章 + 加护/蚀印标记（同行共享位置）
        const showCurses = card.curses && card.curses.length && (ownCards || specView || shownNow);
        const markTags = (typeof BlessSeal !== 'undefined' && BlessSeal.markTags) ? BlessSeal.markTags(card) : [];
        const showMarks = markTags.length && (ownCards || specView || shownNow);
        if (showCurses || isShown || showMarks) {
          const curseTags = document.createElement('div');
          curseTags.className = 'card-list-item__curses';
          if (showCurses) {
            card.curses.forEach(c => {
              const tag = document.createElement('span');
              tag.className = 'card-list-curse-tag';
              tag.dataset.curseName = c.name;
              tag.textContent = '⛓️' + c.name + curseQtyText(c.layers);
              // 仅牌主可点灵咒编辑；被展示给对手看时只读
              if (ownCards) {
                tag.addEventListener('click', (e) => { e.stopPropagation(); openCursePanel(_curseTargetForCard(playerId, card, '手牌中的')); });
              }
              curseTags.appendChild(tag);
            });
          }
          if (showMarks) {
            markTags.forEach(mt => {
              const tag = document.createElement('span');
              tag.className = 'card-list-mark-tag card-list-mark-tag--' + mt.kind;
              const fullText = mt.icon + mt.label + (mt.count > 1 ? '×' + mt.count : '') + '：' + mt.brief;
              const safe = (typeof escapeHTML === 'function') ? escapeHTML(fullText) : fullText;
              tag.innerHTML = (typeof BlessSeal !== 'undefined' && BlessSeal.statIcons) ? BlessSeal.statIcons(safe) : safe;
              tag.title = mt.full;
              curseTags.appendChild(tag);
            });
          }
          if (isShown) {
            const tag = document.createElement('span');
            tag.className = 'card-list-show-tag';
            tag.textContent = '👁 展示 ✕';
            tag.title = '点击取消展示';
            // 双方都能点关闭；观众只读
            if (!specView) {
              tag.addEventListener('click', (e) => { e.stopPropagation(); cancelHandShow(playerId, card); });
            }
            curseTags.appendChild(tag);
          }
          info.appendChild(curseTags);
        }
        item.appendChild(info);
        // 操作按钮（自己可见可点；观众可见但不可点）
        if (ownCards || specView) {
        const actions = document.createElement('div');
        actions.className = 'card-list-item__actions' + (specView && !ownCards ? ' card-list-item__actions--spec' : '');
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn-card-curse-add';
        addBtn.textContent = '➕';
        addBtn.title = '添加灵咒';
        addBtn.addEventListener('click', (e) => { e.stopPropagation(); openCursePanel(_curseTargetForCard(playerId, card, '手牌中的')); });
        actions.appendChild(addBtn);
        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'btn-card-action btn-card-use';
        useBtn.textContent = '使用';
        useBtn.addEventListener('click', () => {
          // 协战牌：先弹分化窗（关闭 = 不使用，牌留在手牌）
          if (window.Bond && Bond.tryUse(playerId, card, () => removeFromHand(playerId, card.id, 'use'))) return;
          removeFromHand(playerId, card.id, 'use');
        });
        const chargeBtn = document.createElement('button');
        chargeBtn.type = 'button';
        chargeBtn.className = 'btn-card-action btn-card-charge';
        chargeBtn.textContent = '蓄力';
        chargeBtn.title = '蓄力使用：将牌暂存在式神身上，稍后完成使用';
        chargeBtn.hidden = true; // 默认隐藏，由左下角「蓄力使用」按钮切换
        chargeBtn.dataset.chargeBtn = 'true';
        chargeBtn.addEventListener('click', () => {
          if (typeof Charge !== 'undefined') {
            Charge.startFromHand(playerId, card);
          } else {
            broadcastSystemMsg('【系统】蓄力模块未加载');
          }
        });
        const renyinBtn = document.createElement('button');
        renyinBtn.type = 'button';
        renyinBtn.className = 'btn-card-action btn-card-renyin';
        renyinBtn.textContent = '连引';
        renyinBtn.title = '连引使用：设置搜索条件，从牌库连引其他卡牌';
        renyinBtn.hidden = true; // 默认隐藏，由左下角「连引使用」按钮切换
        renyinBtn.dataset.renyinBtn = 'true';
        renyinBtn.addEventListener('click', () => {
          if (typeof Renyin !== 'undefined') {
            Renyin.open(playerId, card);
          } else {
            broadcastSystemMsg('【系统】连引模块未加载');
          }
        });
        const discardBtn = document.createElement('button');
        discardBtn.type = 'button';
        discardBtn.className = 'btn-card-action btn-card-discard';
        discardBtn.textContent = '弃置';
        discardBtn.hidden = true; // 默认隐藏，手机端由互斥开关控制，桌面端由 _applyMobileHandMode 恢复
        discardBtn.dataset.discardBtn = 'true';
        discardBtn.addEventListener('click', () => removeFromHand(playerId, card.id, 'discard'));
        // 调度按钮：与牌库中随机一张牌交换位置
        const redrawBtn = document.createElement('button');
        redrawBtn.type = 'button';
        redrawBtn.className = 'btn-card-action btn-card-redraw';
        redrawBtn.textContent = '调度';
        redrawBtn.hidden = true;
        redrawBtn.dataset.redrawBtn = 'true';
        redrawBtn.addEventListener('click', () => swapHandWithDeck(playerId, card.id));
        actions.appendChild(useBtn);
        actions.appendChild(chargeBtn);
        actions.appendChild(renyinBtn);
        actions.appendChild(discardBtn);
        actions.appendChild(redrawBtn);
        // 置入牌库按钮
        const toDeckBtn = document.createElement('button');
        toDeckBtn.type = 'button';
        toDeckBtn.className = 'btn-card-action btn-card-to-deck';
        toDeckBtn.textContent = '置入牌库';
        toDeckBtn.hidden = true; // 默认隐藏，由互斥开关控制
        toDeckBtn.dataset.toDeckBtn = 'true';
        toDeckBtn.addEventListener('click', () => moveToDeckFromHand(playerId, card.id));
        actions.appendChild(toDeckBtn);
        // 堆叠按钮：仅「设置堆叠」模式下显示（只给自己的牌）
        const stackBtn = document.createElement('button');
        stackBtn.type = 'button';
        stackBtn.className = 'btn-card-action btn-card-stack';
        stackBtn.textContent = '堆叠';
        stackBtn.title = '调整这一叠的层数 / 本叠上限，或修改本局的堆叠设置';
        stackBtn.hidden = true;   // 默认隐藏，由「设置堆叠」互斥开关控制
        stackBtn.dataset.stackBtn = 'true';
        stackBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (window.StackManage) {
            window.StackManage.open(playerId, card, {
              canEdit: ownCards && !specView,
              // 窗内改层数 / 上限后，就地刷新本行（不整表重绘）
              onChanged: function () { if (stackCtl && stackCtl.__stackRefresh) stackCtl.__stackRefresh(); },
            });
          }
        });
        actions.appendChild(stackBtn);
        // 启悟机制激活时，显示"置入启悟"按钮（默认隐藏，由互斥开关控制）
        if (typeof oracleActive !== 'undefined' && oracleActive[playerId] && typeof moveToOracle === 'function') {
          const oracleMoveBtn = document.createElement('button');
          oracleMoveBtn.type = 'button';
          oracleMoveBtn.className = 'btn-card-move-oracle';
          oracleMoveBtn.textContent = '置入启悟';
          oracleMoveBtn.hidden = true;
          oracleMoveBtn.dataset.toOracleBtn = 'true';
          oracleMoveBtn.addEventListener('click', () => moveToOracle(playerId, card.id));
          actions.appendChild(oracleMoveBtn);
        }
        item.appendChild(actions);
        } // end if (ownCards)
        cardListBody.appendChild(item);
      });
      if (typeof _applyMobileHandMode === 'function') _applyMobileHandMode();
      } catch(e) {
        console.error('[RenderHand] 渲染手牌失败:', e);
        cardListBody.innerHTML = '<div class="card-list-empty">手牌渲染出错，请查看控制台</div>';
      }
    }

    /** 取消某张手牌的展示（双方都能点徽章关闭） */
    function cancelHandShow(playerId, card) {
      const shows = playerHandShows[playerId];
      if (!shows || !shows.has(card.id)) return;
      shows.delete(card.id);
      if (typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'hand-shown', playerId, cardIds: [...shows] });
      }
      const opPid = (typeof localPlayerId !== 'undefined' && localPlayerId && localPlayerId !== '0') ? localPlayerId : '1';
      const opName = getPlayerName(opPid);
      const tgtName = getPlayerName(playerId);
      const cardName = card.name || '(未命名)';
      if (String(opPid) === String(playerId)) {
        broadcastSystemMsg(`【系统】${opName}取消了「${cardName}」的展示`);
      } else {
        broadcastSystemMsg(`【系统】${opName}取消了${tgtName}的「${cardName}」的展示`);
      }
      refreshOpenListDialog(playerId);
    }

    function renderDeckList(playerId) {
      try {
      let { deck } = getPlayerCardState(playerId);
      // 过滤无效卡牌数据
      deck = (deck || []).filter(c => c && typeof c === 'object');
      getPlayerCardState(playerId).deck = deck;
      cardListBody.innerHTML = '';
      if (!deck.length) {
        const empty = document.createElement('div');
        empty.className = 'card-list-empty';
        empty.textContent = '牌库为空';
        cardListBody.appendChild(empty);
        document.getElementById('deck-summary-header').hidden = true;
        return;
      }

      const total = deck.length;
      const cursedCount = deck.filter(c => c.curses && c.curses.length).length;
      const viewerId = getViewerPlayerId();
      const revealedSet = playerRevealedCards[viewerId] || new Set();
      const specView = (typeof isSpectator !== 'undefined' && isSpectator);

      // 顶栏：总数 + 灵咒提示
      const summaryEl = document.getElementById('deck-summary-header');
      summaryEl.hidden = false;
      summaryEl.innerHTML = `<span class="deck-summary__total">📚 牌库（共${total}张）</span>`;
      if (cursedCount > 0) {
        summaryEl.innerHTML += `<span class="deck-summary__curse-hint">⚠ 牌库中有灵咒结附（${cursedCount}张）</span>`;
      }

      // ===== 统一按顺序排列（己方/对方均如此）=====
      const section = document.createElement('div');
      section.className = 'deck-group';
      const sectionHeader = document.createElement('div');
      sectionHeader.className = 'deck-group__header';
      sectionHeader.textContent = `▼ 牌库顺序（${total}）`;
      section.appendChild(sectionHeader);

      deck.forEach((card, idx) => {
        if (!card || typeof card !== 'object') return;
        const row = document.createElement('div');
        row.className = 'deck-group__row';

        const posSpan = document.createElement('span');
        posSpan.className = 'deck-group__count';
        posSpan.textContent = `#${idx + 1}`;
        posSpan.style.minWidth = '2.5em';
        row.appendChild(posSpan);

        const nameSpan = document.createElement('span');
        const isRevealed = revealedSet.has(card.id);
        const isFateRevealed = (playerFateRevealedCards[viewerId] && playerFateRevealedCards[viewerId].has(card.id));
        if (isRevealed || isFateRevealed || specView) {
          nameSpan.className = 'deck-group__name';
          const labels = [];
          if (isRevealed) labels.push('已占卜');
          if (isFateRevealed) labels.push('已命运抉择');
          nameSpan.textContent = card.name + (labels.length ? '（' + labels.join('，') + '）' : '');
          nameSpan.style.cursor = 'help';
          // 食材牌/佳肴：存储数据供浮窗显示
          if (card._food) {
            nameSpan.dataset.food = JSON.stringify(card);
          }
          // 已揭示的灵咒标签
          if (card.curses && card.curses.length) {
            const curseSpan = document.createElement('span');
            curseSpan.className = 'breakdown-card-row__curses';
            curseSpan.style.marginLeft = '6px';
            card.curses.forEach(c => {
              const tag = document.createElement('span');
              tag.className = 'breakdown-card-row__curse-tag';
              tag.textContent = '⛓️' + c.name + curseQtyText(c.layers);
              curseSpan.appendChild(tag);
            });
            row.appendChild(curseSpan);
          }
        } else {
          nameSpan.className = 'deck-group__name';
          nameSpan.textContent = '未知';
          nameSpan.style.color = 'var(--text-muted, #888)';
        }
        row.appendChild(nameSpan);

        // 堆叠层数：只在牌名已公开的行上显示（自己调的牌库弹窗里名字是“未知”的不显示）
        const deckOwn = isViewingOwnCards(playerId) && !specView;
        const deckNameShown = specView || isRevealed || isFateRevealed;
        if (deckNameShown && typeof window.StackManage === 'object'
            && window.StackManage.limitOf(playerId, card, deckOwn) > 0) {
          let ctl = null;
          ctl = window.StackManage.buildInline(playerId, card, deckOwn, function () {
            if (ctl && ctl.__stackRefresh) ctl.__stackRefresh();
          });
          row.appendChild(ctl);
        }

        // 灵咒按钮（仅自己的牌库、非观众——与堆叠控件同条件）：给这张牌结附/查看/修改灵咒
        if (deckOwn) {
          const curseBtn = document.createElement('button');
          curseBtn.type = 'button';
          curseBtn.className = 'btn-card-action btn-card-curse-deck';
          curseBtn.textContent = '⛓️';
          curseBtn.title = '结附 / 查看灵咒';
          curseBtn.style.cssText = 'font-size:10px;padding:2px 6px;flex-shrink:0;';
          curseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const revealed = !!(isRevealed || isFateRevealed);
            openCursePanel(_curseTargetForCard(playerId, card, '牌库中的', {
              title: revealed ? card.name : ('牌库第 ' + (idx + 1) + ' 张'),
            }));
          });
          row.appendChild(curseBtn);
        }

        // 弃牌按钮（自己牌库可点；观众可见但不可点）
        if (isViewingOwnCards(playerId) || specView) {
          const discardBtn = document.createElement('button');
          discardBtn.type = 'button';
          discardBtn.className = 'btn-card-action btn-card-discard';
          discardBtn.textContent = '弃牌';
          discardBtn.style.cssText = 'font-size:10px;padding:2px 6px;flex-shrink:0;';
          if (specView && !isViewingOwnCards(playerId)) discardBtn.disabled = true;
          discardBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            discardFromDeckById(playerId, card.id);
          });
          row.appendChild(discardBtn);
        }

        section.appendChild(row);
      });
      cardListBody.appendChild(section);
      } catch(e) {
        console.error('[RenderDeck] 渲染牌库失败:', e);
        cardListBody.innerHTML = '<div class="card-list-empty">牌库渲染出错，请查看控制台</div>';
      }
    }

    // ---- 手牌/牌库弹窗拖拽 ----
    let cardListDragOffset = { x: 0, y: 0 };
    let cardListDragStart = null;
    const cardListDialogEl = cardListOverlay.querySelector('.speak-dialog');

    cardListTitle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      cardListDragStart = { x: e.clientX - cardListDragOffset.x, y: e.clientY - cardListDragOffset.y };
      cardListDialogEl.style.cursor = 'grabbing';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!cardListDragStart || cardListOverlay.hidden) return;
      cardListDragOffset.x = e.clientX - cardListDragStart.x;
      cardListDragOffset.y = e.clientY - cardListDragStart.y;
      const tx = `translate(${cardListDragOffset.x}px, ${cardListDragOffset.y}px)`;
      cardListDialogEl.style.transform = tx;
      cardListDialogEl.style.transition = 'none';
      // 牌表侧窗跟随移动
      if (deckBreakdownPanel && !deckBreakdownPanel.hidden) {
        deckBreakdownPanel.style.transform = tx;
        deckBreakdownPanel.style.transition = 'none';
      }
    });

    document.addEventListener('mouseup', () => {
      if (!cardListDragStart) return;
      cardListDragStart = null;
      cardListDialogEl.style.cursor = '';
      if (deckBreakdownPanel) deckBreakdownPanel.style.cursor = '';
    });

    function openCardListDialog({ title, playerId, type }) {
      cardListContext = { playerId, type };
      // 重置连引/蓄力按钮状态
      renyinBtnsVisible = false;
      chargeBtnsVisible = false;
      _mobileHandMode = '';
      const chargeToggleBtn = document.getElementById('card-list-charge-toggle');
      if (chargeToggleBtn) {
        chargeToggleBtn.hidden = false;   // 显隐由整排（#hand-action-toggles2）统一控制
      }
      const toggleBtn = document.getElementById('card-list-renyin-toggle');
      if (toggleBtn) {
        toggleBtn.hidden = false;         // 同上：样式与其它互斥开关统一
      }
      // 手机端互斥开关排：仅自己手牌显示
      const togglesRow = document.getElementById('hand-action-toggles');
      const togglesRow2 = document.getElementById('hand-action-toggles2');
      // 两排开关（调度/弃置/置入牌库/置入启悟区 + 蓄力/连引/设置堆叠）：仅自己的手牌显示
      const showHandToggles = (type === 'hand' && isViewingOwnCards(playerId));
      if (togglesRow) togglesRow.hidden = !showHandToggles;
      if (togglesRow2) togglesRow2.hidden = !showHandToggles;
      // 观众：灵咒工具栏（输入框+随机结附+优先不重复）置灰禁点
      const specLock = (typeof isSpectator !== 'undefined' && isSpectator);
      const curseBar = document.getElementById('curse-random-bar');
      if (curseBar) {
        curseBar.classList.toggle('curse-random-bar--spec', !!specLock);
        curseBar.querySelectorAll('input, button').forEach(el => { el.disabled = !!specLock; });
      }
      // 牌库模式：显示「⚙️ 更多方式」、隐藏「🔄 优先不重复」（牌库默认即优先不重复）；手牌模式相反，维持原样
      const curseMoreBtn = document.getElementById('btn-curse-more');
      if (curseMoreBtn) curseMoreBtn.hidden = (type !== 'deck');
      const curseToggleBtnOpen = document.getElementById('btn-curse-toggle');
      if (curseToggleBtnOpen) curseToggleBtnOpen.hidden = (type === 'deck');
      // 打开/切换列表时关掉可能还开着的批量面板（避免上下文变化）
      _closeCurseBatchPanel();
      // 置入启悟区开关：仅在该牌手已开启启悟机制时显示
      const toOracleToggle = document.querySelector('.hand-toggle-btn[data-hand-mode="tooracle"]');
      if (toOracleToggle) {
        toOracleToggle.hidden = !(type === 'hand' && isViewingOwnCards(playerId) && typeof oracleActive !== 'undefined' && oracleActive[playerId]);
      }
      cardListTitle.textContent = title;
      // 先清除牌库汇总（防止切换视图时残留）
      document.getElementById('deck-summary-header').hidden = true;
      document.getElementById('deck-summary-header').innerHTML = '';
      if (type === 'hand') renderHandList(playerId);
      else renderDeckList(playerId);
      // 牌表按钮：仅自己牌库可见（查看对手牌库时隐藏）
      cardListBreakdownBtn.hidden = (type !== 'deck' || !isViewingOwnCards(playerId));
      cardListBreakdownBtn.textContent = '📋 查看牌表';
      // 移动牌库按钮：仅自己的牌库、牌库非空、非观众
      if (deckMoveListBtn) {
        const specView = (typeof isSpectator !== 'undefined' && isSpectator);
        deckMoveListBtn.hidden = (type !== 'deck' || !isViewingOwnCards(playerId) || specView || !getPlayerCardState(playerId).deck.length);
      }
      // 初始手牌按钮：仅在自己手牌弹窗中显示
      const initialHandBtn = document.getElementById('card-list-initial-hand-btn');
      if (initialHandBtn) {
        initialHandBtn.hidden = (type !== 'hand' || !isViewingOwnCards(playerId) || !getPlayerCardState(playerId).deck.length);
      }
      _resetBreakdownPanel();
      // 重置拖拽偏移
      cardListDragOffset = { x: 0, y: 0 };
      cardListDialogEl.style.transform = '';
      cardListDialogEl.style.transition = '';
      if (deckBreakdownPanel) {
        deckBreakdownPanel.style.transform = '';
        deckBreakdownPanel.style.transition = '';
      }
      cardListOverlay.hidden = false;
      _applyMobileHandMode();
      _refreshCardListBtnTexts();
    }

    function closeCardListDialog() {
      cardListOverlay.hidden = true;
      cardListContext = null;
      _deckMoveClose();
      _closeCurseBatchPanel();
      cardListBody.innerHTML = '';
      document.getElementById('deck-summary-header').hidden = true;
      document.getElementById('deck-summary-header').innerHTML = '';
      _resetBreakdownPanel();
    }

    function refreshOpenListDialog(playerId) {
      if (!cardListContext) return;
      // 用字符串比较：调用方传 number/string 都要能刷到（否则会默默不刷新）
      if (cardListContext.playerId != null && playerId != null
          && String(cardListContext.playerId) !== String(playerId)) return;
      if (cardListContext.type === 'hand') renderHandList(cardListContext.playerId);
      else { renderDeckList(cardListContext.playerId); refreshDeckBreakdown(cardListContext.playerId); }
    }

    // ================================================================
    //  ↕ 移动牌库：按「定位 + 筛选」找出牌，整体上移/下移 N 位
    // ================================================================
    const DM_LEVELS = [['1', '1级'], ['2', '2级'], ['3', '3级'], ['其他', '其他']];
    const DM_RARITIES = [['R', 'R'], ['SR', 'SR'], ['SSR', 'SSR'], ['其他', '其他']];
    const DM_TYPES = [['battle', '战斗'], ['spell', '法术'], ['form', '形态'], ['realm', '幻境'], ['bond', '协战'], ['其他', '其他']];
    const DM_KNOWN_TYPES = ['battle', 'spell', 'form', 'realm', 'bond'];
    const DM_NO_KW = '__no_kw__';   // 「无关键词」特殊值（不参与候选列表）
    const DM_NEUTRAL_OWNER = '中立或无所属';   // 没有式神归属的牌统一归到这一项

    /** 归属名归一：空 / 中立 / 无归属 / 无所属 / 未知 → 统一叫「中立或无所属」 */
    function _dmOwnerLabel(raw) {
      const s = String(raw == null ? '' : raw).trim();
      if (!s || s === '中立' || s === '无归属' || s === '无所属' || s === '未知') return DM_NEUTRAL_OWNER;
      return s;
    }

    /** 某张牌的归属列表（已归一；没有归属的返回 [DM_NEUTRAL_OWNER]） */
    function _dmOwnerList(meta) {
      const raw = (meta && meta.owners) ? meta.owners : [];
      const uniq = [...new Set(raw.map(_dmOwnerLabel).filter(Boolean))];
      return uniq.length ? uniq : [DM_NEUTRAL_OWNER];
    }

    let deckMoveCtx = null;

    /** 单张牌的匹配元信息（与检索/连引同一口径：先查数据库，再回退卡牌自身字段） */
    function _deckMoveMeta(card) {
      const db = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(card.name) : null;
      const lvRaw = (db && db.level != null) ? db.level : card.level;
      const lv = Number(lvRaw);
      const typeRaw = String((db && db.type) || card.type || '');
      const rarRaw = String((db && db.rarity) || card.rarity || '');
      const kws = (db && Array.isArray(db.keywords)) ? db.keywords : (Array.isArray(card.keywords) ? card.keywords : []);
      const _dmTagArr = v => Array.isArray(v) ? v.filter(Boolean) : (typeof v === 'string' ? v.split(/[,，、\s]+/).filter(Boolean) : []);
      const _dbTags = _dmTagArr(db && db.tags);
      const tgs = _dbTags.length ? _dbTags : _dmTagArr(card.tags);
      // 归属：协战牌 = bondOwners 集合（不看 card.owner）；普通牌 = 牌面 owner（导入指定）优先 → 数据库
      const _isBond = !!(db && db.type === 'bond');
      const _bondOwners = (_isBond && Array.isArray(db.bondOwners)) ? db.bondOwners.filter(Boolean).map(String) : [];
      const _ownerFace = String(card.owner || '').trim();
      const _ownerDb = String((db && db.owner) || '').trim();
      const owners = _isBond
        ? (_bondOwners.length ? _bondOwners : (_ownerFace ? [_ownerFace] : (_ownerDb ? [_ownerDb] : [])))
        : (_ownerFace ? [_ownerFace] : (_ownerDb ? [_ownerDb] : []));
      return {
        level: (lv === 1 || lv === 2 || lv === 3) ? String(lv) : '其他',
        type: DM_KNOWN_TYPES.indexOf(typeRaw) !== -1 ? typeRaw : '其他',
        rarity: (rarRaw === 'R' || rarRaw === 'SR' || rarRaw === 'SSR') ? rarRaw : '其他',
        owner: _dmOwnerLabel(owners[0]),   // 兼容旧用法（单值，已归一）
        owners: owners,               // 归属集合（匹配用这个）
        bond: _isBond,
        keywords: kws.filter(Boolean).map(String),
        tags: tgs.filter(Boolean).map(String),
      };
    }

    /** 扫一遍牌库生成候选池（顺带把无效数据过滤回写，保证下标与 state.deck 完全一致） */
    function _deckMovePool(playerId) {
      const st = getPlayerCardState(playerId);
      st.deck = (st.deck || []).filter(c => c && typeof c === 'object');
      const owners = new Map(), names = new Map(), kws = new Map(), tags = new Map();
      let noKwCount = 0;
      st.deck.forEach(card => {
        const m = _deckMoveMeta(card);
        const ownList = _dmOwnerList(m);   // 没有式神归属的 → 「中立或无所属」
        ownList.forEach(o => owners.set(o, (owners.get(o) || 0) + 1));
        const nm = String(card.name || '(未命名)');
        names.set(nm, (names.get(nm) || 0) + 1);
        if (!m.keywords.length) noKwCount++;
        new Set(m.keywords).forEach(k => kws.set(k, (kws.get(k) || 0) + 1));
        new Set(m.tags).forEach(t => tags.set(t, (tags.get(t) || 0) + 1));
      });
      return { deck: st.deck, owners, names, kws, tags, noKwCount };
    }

    function _dmSortEntries(map) {
      return [...map.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh'));
    }

    /** 当前条件下匹配到的牌库下标（升序） */
    function _deckMoveMatched(ctx) {
      const deck = ctx.pool.deck;
      const out = [];
      if (ctx.locate === 'pos') {
        const start = Math.min(Math.max(1, ctx.posStart), deck.length) - 1;
        const count = Math.max(1, Math.min(ctx.posCount, deck.length - start));
        for (let i = start; i < start + count; i++) out.push(i);
        return out;
      }
      // 关键词：「全部」= 不筛；否则「无关键词」与具体关键词可**自由组合**（命中任一项即可）
      const selWords = [...ctx.sel.kw].filter(k => k !== DM_NO_KW);
      const selNone = ctx.sel.kw.has(DM_NO_KW);
      const kwHit = (m) => {
        if (selNone && !m.keywords.length) return true;
        if (selWords.length && m.keywords.some(k => selWords.indexOf(k) !== -1)) return true;
        return false;
      };
      const tagOn = ctx.cand.tag.length > 0 && ctx.sel.tag.size < ctx.cand.tag.length;
      deck.forEach((card, i) => {
        const m = _deckMoveMeta(card);
        if (ctx.locate === 'shikigami' && _dmOwnerList(m).indexOf(ctx.ownerVal) === -1) return;
        if (ctx.locate === 'card' && String(card.name || '(未命名)') !== ctx.cardNameVal) return;
        if (!ctx.sel.level.has(m.level)) return;
        if (!ctx.sel.rarity.has(m.rarity)) return;
        if (!ctx.sel.type.has(m.type)) return;
        if (!ctx.kwAll && !kwHit(m)) return;
        if (tagOn && !m.tags.some(t => ctx.sel.tag.has(t))) return;
        out.push(i);
      });
      return out;
    }

    /** 稳定移位：返回新的牌库数组；没有实际位移时返回 null（已在顶/底） */
    function _deckMoveShift(deck, matched, dir, distance) {
      const len = deck.length;
      if (!len || !matched.length) return null;
      const delta = (dir === 'up' ? -1 : 1) * distance;
      const target = matched.map(p => Math.max(0, Math.min(len - 1, p + delta)));
      // 多张牌不能挤到同一格：按移动方向依次错开（保持相对顺序）
      if (dir === 'up') {
        for (let i = 0; i < target.length; i++) {
          const min = i === 0 ? 0 : target[i - 1] + 1;
          if (target[i] < min) target[i] = min;
        }
      } else {
        for (let i = target.length - 1; i >= 0; i--) {
          const max = (i === target.length - 1) ? len - 1 : target[i + 1] - 1;
          if (target[i] > max) target[i] = max;
        }
      }
      if (target.every((v, i) => v === matched[i])) return null;   // 已经在顶/底，无位移
      const movingIdx = new Set(matched);
      const movingCards = matched.map(i => deck[i]);
      const restCards = deck.filter((_, i) => !movingIdx.has(i));
      const result = new Array(len);
      const occupied = new Set(target);
      target.forEach((pos, k) => { result[pos] = movingCards[k]; });
      let ri = 0;
      for (let i = 0; i < len; i++) { if (!occupied.has(i)) result[i] = restCards[ri++]; }
      return result;
    }

    function _deckMoveFixedPills(dim, defs, sel) {
      return defs.map(([val, label]) =>
        `<button type="button" class="deck-move-opt${sel.has(val) ? ' active' : ''}" data-dim="${dim}" data-val="${escapeHTML(val)}">${escapeHTML(label)}</button>`
      ).join('');
    }

    function _deckMoveCountPills(dim, entries, sel) {
      return entries.map(([val, n]) =>
        `<button type="button" class="deck-move-opt${sel.has(val) ? ' active' : ''}" data-dim="${dim}" data-val="${escapeHTML(String(val))}">${escapeHTML(String(val))}×${n}</button>`
      ).join('');
    }

    function _deckMoveRenderBody() {
      const c = deckMoveCtx;
      if (!c || !deckMoveBody) return;
      const locates = [['all', '无限制'], ['shikigami', '式神'], ['card', '牌名'], ['pos', '位置']];
      const locateHTML = locates.map(([val, label]) =>
        `<button type="button" class="deck-move-opt${c.locate === val ? ' active' : ''}" data-locate="${val}">${label}</button>`
      ).join('');

      let valueHTML = '';
      if (c.locate === 'shikigami') {
        const opts = _dmSortEntries(c.pool.owners).map(([o, n]) =>
          `<option value="${escapeHTML(String(o))}"${String(o) === c.ownerVal ? ' selected' : ''}>${escapeHTML(String(o))}（${n}张）</option>`).join('');
        valueHTML = `<select class="deck-move-select" id="deck-move-select">${opts}</select>`;
      } else if (c.locate === 'card') {
        const opts = _dmSortEntries(c.pool.names).map(([nm, n]) =>
          `<option value="${escapeHTML(String(nm))}"${String(nm) === c.cardNameVal ? ' selected' : ''}>${escapeHTML(String(nm))}（${n}张）</option>`).join('');
        valueHTML = `<select class="deck-move-select" id="deck-move-select">${opts}</select>`;
      } else if (c.locate === 'pos') {
        const maxPos = c.pool.deck.length;
        valueHTML = `<span class="deck-move-postext">第</span>` +
          `<input type="number" class="deck-move-num" id="deck-move-pos-start" value="${c.posStart}" min="1" max="${maxPos}">` +
          `<span class="deck-move-postext">张起，共</span>` +
          `<input type="number" class="deck-move-num" id="deck-move-pos-count" value="${c.posCount}" min="1" max="${maxPos}">` +
          `<span class="deck-move-postext">张</span>`;
      }
      // 无限制：不限制对象，不需要「对象」行（弹窗会自动收缩）
      const valueRowHTML = (c.locate === 'all') ? '' :
        `<div class="deck-move-row deck-move-row--obj"><span class="deck-move-label">对象</span>${valueHTML}</div>`;

      const filtersOff = (c.locate === 'pos');
      let filtersHTML = `<div class="deck-move-filter-row"><span class="deck-move-label">等级</span><div class="deck-move-opts">${_deckMoveFixedPills('level', DM_LEVELS, c.sel.level)}</div></div>` +
        `<div class="deck-move-filter-row"><span class="deck-move-label">稀有度</span><div class="deck-move-opts">${_deckMoveFixedPills('rarity', DM_RARITIES, c.sel.rarity)}</div></div>` +
        `<div class="deck-move-filter-row"><span class="deck-move-label">类型</span><div class="deck-move-opts">${_deckMoveFixedPills('type', DM_TYPES, c.sel.type)}</div></div>`;
      if (c.cand.kw.length) {
        // 关键词：第一排 = 标题 + 「全部」；第二排 = 其余按钮
        // 「全部」高亮只看 kwAll 标记：手动逐个选满时保持各个关键词高亮，不跳到「全部」
        const allPill = `<button type="button" class="deck-move-opt${c.kwAll ? ' active' : ''}" data-dim="kw" data-special="all">全部</button>`;
        const restPills = `<button type="button" class="deck-move-opt${c.sel.kw.has(DM_NO_KW) ? ' active' : ''}" data-dim="kw" data-special="none">无关键词×${c.pool.noKwCount || 0}</button>` +
          _deckMoveCountPills('kw', _dmSortEntries(c.pool.kws), c.kwAll ? new Set() : c.sel.kw);
        filtersHTML += `<div class="deck-move-filter-row deck-move-filter-row--kw1"><span class="deck-move-label">关键词</span><div class="deck-move-opts">${allPill}</div></div>` +
          `<div class="deck-move-filter-row deck-move-filter-row--kw2"><div class="deck-move-opts">${restPills}</div></div>`;
      }
      if (c.cand.tag.length) {
        filtersHTML += `<div class="deck-move-filter-row"><span class="deck-move-label">标签</span><div class="deck-move-opts">${_deckMoveCountPills('tag', _dmSortEntries(c.pool.tags), c.sel.tag)}</div></div>`;
      }

      // 三段式：定位/对象固定在上；筛选区为滚动区；方向/距离固定在下面
      deckMoveBody.innerHTML = `
        <div class="deck-move-fixed-top">
          <div class="deck-move-row"><span class="deck-move-label">定位</span><div class="deck-move-opts">${locateHTML}</div></div>
          ${valueRowHTML}
          ${filtersOff ? '<div class="deck-move-hint">位置已确定单张牌，无需筛选</div>' : ''}
        </div>
        <div class="deck-move-scroll">
          <div class="deck-move-filters${filtersOff ? ' deck-move-filters--off' : ''}">
            ${filtersHTML}
          </div>
        </div>
        <div class="deck-move-fixed-bottom">
          <div class="deck-move-row deck-move-row--sep">
            <span class="deck-move-label">方向</span>
            <div class="deck-move-opts">
              <button type="button" class="deck-move-opt deck-move-dir${c.dir === 'up' ? ' active' : ''}" data-dir="up">↑ 上移</button>
              <button type="button" class="deck-move-opt deck-move-dir${c.dir === 'down' ? ' active' : ''}" data-dir="down">↓ 下移</button>
            </div>
            <span class="deck-move-dist-group">
              <span class="deck-move-label">距离</span>
              <input type="number" class="deck-move-num" id="deck-move-distance" value="${c.distance}" min="1" max="99">
              <span class="deck-move-postext">位</span>
            </span>
          </div>
        </div>`;
    }

    /** 刷新「牌库共 N 张牌，匹配 M 张」与确定按钮可用性（不重建 DOM，避免输入时失焦） */
    function _deckMoveRecalc() {
      const c = deckMoveCtx;
      if (!c) return;
      const el = document.getElementById('deck-move-match');
      let warn = '';
      if (c.locate !== 'pos') {
        if (c.sel.level.size === 0) warn = '请至少选择一个等级';
        else if (c.sel.rarity.size === 0) warn = '请至少选择一个稀有度';
        else if (c.sel.type.size === 0) warn = '请至少选择一个类型';
        else if (c.cand.kw.length && !c.kwAll && c.sel.kw.size === 0) warn = '请至少选择一个关键词';
        else if (c.cand.tag.length && c.sel.tag.size === 0) warn = '请至少选择一个标签';
      }
      const matched = _deckMoveMatched(c);
      if (el) {
        const head = '牌库共 ' + c.pool.deck.length + ' 张牌，';
        el.textContent = head + (warn || (matched.length ? ('匹配 ' + matched.length + ' 张') : '没有匹配的牌'));
        el.classList.toggle('deck-move-match--warn', !!warn || matched.length === 0);
      }
      if (deckMoveConfirmBtn) deckMoveConfirmBtn.disabled = !!warn || matched.length === 0;
    }

    function _deckMoveOpen(playerId) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (!deckMoveOverlay || !deckMoveBody) return;
      const pool = _deckMovePool(playerId);
      if (!pool.deck.length) {
        broadcastSystemMsg(`【系统】牌库为空，无需移动`);
        return;
      }
      const owners = _dmSortEntries(pool.owners);
      const names = _dmSortEntries(pool.names);
      const candKw = _dmSortEntries(pool.kws).map(e => String(e[0]));
      const candTag = _dmSortEntries(pool.tags).map(e => String(e[0]));
      deckMoveCtx = {
        playerId, pool,
        locate: 'all',
        ownerVal: owners.length ? String(owners[0][0]) : DM_NEUTRAL_OWNER,
        cardNameVal: names.length ? String(names[0][0]) : '',
        posStart: 1, posCount: 1,
        cand: { kw: candKw, tag: candTag },
        sel: {
          level: new Set(DM_LEVELS.map(d => d[0])),
          rarity: new Set(DM_RARITIES.map(d => d[0])),
          type: new Set(DM_TYPES.map(d => d[0])),
          kw: new Set(candKw),
          tag: new Set(candTag),
        },
        kwAll: true,          
        dir: 'up',
        distance: 1,
      };
      _deckMoveRenderBody();
      deckMoveOverlay.hidden = false;
      _deckMoveRecalc();
    }

    function _deckMoveClose() {
      if (deckMoveOverlay) deckMoveOverlay.hidden = true;
      if (deckMoveBody) deckMoveBody.innerHTML = '';
      deckMoveCtx = null;
    }

    /** 把定位条件转成一句人话（系统消息与本地提示共用） */
    function _deckMoveLocateDesc(c, matched) {
      if (c.locate === 'all') return '定位为无限制';
      if (c.locate === 'shikigami') {
        return (c.ownerVal === DM_NEUTRAL_OWNER || c.ownerVal === '中立' || c.ownerVal === '无所属')
          ? '定位为中立或无所属的牌'
          : ('定位为' + c.ownerVal + '式神的牌');
      }
      if (c.locate === 'card') return '定位为牌名' + c.cardNameVal + '的牌';
      const start = matched.length ? (matched[0] + 1) : 1;
      return '定位为第' + start + '位共' + matched.length + '张的牌';
    }

    function _deckMoveConfirm() {
      const c = deckMoveCtx;
      if (!c) return;
      const matched = _deckMoveMatched(c);
      if (!matched.length) return;
      // 允许「原地移动」：已经在牌库顶/底时也照常走流程，只是不改牌库
      const next = _deckMoveShift(c.pool.deck, matched, c.dir, c.distance);
      const pid = c.playerId;
      if (next) {
        getPlayerCardState(pid).deck = next;
        updateDeckButtons(pid);
        refreshOpenListDialog(pid);
        if (typeof syncDeckState === 'function') syncDeckState(pid);
      }
      // 先关弹窗再发消息：万一消息环节出异常，弹窗不会卡住
      _deckMoveClose();
      const moveDesc = `${matched.length} 张牌 ${c.dir === 'up' ? '↑ 上移' : '↓ 下移'} ${c.distance} 位`;
      const locDesc = _deckMoveLocateDesc(c, matched);
      // 操作者本人：加一个醒目的本地提示（对方看不到）
      if (typeof showActionToast === 'function') showActionToast('牌库已调整', `${moveDesc}　${locDesc}`);
      broadcastSystemMsg(`【系统】${getPlayerName(pid)}调整了牌库顺序（${moveDesc}）（${locDesc}）`);
    }

    function drawCard(playerId) {
      const state = getPlayerCardState(playerId);
      if (!state.deck.length) {
        broadcastSystemMsg(`【系统】${getPlayerName(playerId)}试图抽牌，但牌库已空`);
        return;
      }
      const card = state.deck.shift();
      pushCardToHand(playerId, card);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}抽了一张牌`);
      // 飞行动画：牌库 → 手牌
      if (typeof CardFlight !== 'undefined') {
        CardFlight.flyAndBroadcast(playerId, 'deck', 'hand');
      }
    }

    /** 调度：手牌与牌库中随机一张牌交换（交换进牌库的牌保持被换走那张的位置） */
    function swapHandWithDeck(playerId, cardId) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      const state = getPlayerCardState(playerId);
      if (!state.deck.length) {
        broadcastSystemMsg('【系统】' + getPlayerName(playerId) + '试图调度，但牌库已空');
        return;
      }
      const hi = state.hand.findIndex(card => card.id === cardId);
      if (hi === -1) return;
      const di = Math.floor(Math.random() * state.deck.length);
      const handCard = state.hand[hi];
      const deckCard = state.deck[di];
      state.deck[di] = handCard;   // 手牌放入被换走那张牌的原位置
      state.hand[hi] = deckCard;
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      // 公开消息：对手只能看到“调度了一张手牌”；具体换了什么仅操作者可见
      broadcastSystemMsg('【系统】' + getPlayerName(playerId) + '调度了一张手牌');
      if (typeof addSystemChatMessage === 'function') {
        addSystemChatMessage('【系统】调度：手牌「' + handCard.name + '」与牌库「' + deckCard.name + '」交换（此信息仅你可见）');
      }
      // 调度动画：一张牌从手牌飞向牌库，一张从牌库飞向手牌（联机双方可见）
      if (typeof CardFlight !== 'undefined') {
        CardFlight.flyAndBroadcast(playerId, 'hand', 'deck', { duration: 0.55 });
        CardFlight.flyAndBroadcast(playerId, 'deck', 'hand', { duration: 0.55 });
      }
    }

    function removeFromHand(playerId, cardId, action) {
      // 观众禁止任何手牌操作
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      const state = getPlayerCardState(playerId);
      const index = state.hand.findIndex(card => card.id === cardId);
      if (index === -1) return;
      const card = state.hand[index];
      // 加护/蚀印：离手（使用/弃置）前先把效果文本记下来，然后清掉标记
      const markInfoText = (typeof BlessSeal !== 'undefined' && BlessSeal.markSuffix) ? BlessSeal.markSuffix(card) : '';
      // 对手可见版：去掉加护效果文本（蚀印公开，见 PRD §十二）
      const oppMarkInfoText = (markInfoText && typeof BlessSeal !== 'undefined' && BlessSeal.markSuffix)
        ? BlessSeal.markSuffix(card, { publicOnly: true }) : markInfoText;
      if (typeof BlessSeal !== 'undefined' && BlessSeal.clearMarks) BlessSeal.clearMarks(card);
      state.hand.splice(index, 1);

      // 加入坟场（使用/弃置都进；从坟场再使用时不再重复进坟场）
      if (window._graveUseInProgress) {
        card.used = true;
      } else {
        if (!state.grave) state.grave = [];
        card.used = (action === 'use');
        card._graveAdded = false;   // 重新进坟场的牌按“使用/弃置”归类
        state.grave.push(card);
      }

      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      if (typeof window.refreshGraveButtons === 'function') window.refreshGraveButtons();
      const verb = action === 'use' ? (window._chargeCompleting ? '完成了蓄力，使用了' : '使用了') : '弃置了';

      // 醉仙引：使用后回一张到商店库存并加入优先队列
      if (action === 'use' && card.name === '醉仙引' && typeof window.applyZuiXianYin === 'function') {
        window.applyZuiXianYin(playerId);
      }

      // 使用幻境牌时，自动添加到幻境/效果面板
      if (action === 'use') {
        const stackInfo = (card._maxStack > 0) ? `（${card._stack || 1}/${card._maxStack}）` : '';
        const curseInfo = (card.curses && card.curses.length) ? '（结附灵咒：' + card.curses.map(c => c.name + '×' + c.layers).join('、') + '）' : '';
        const mainMsg = `【系统】${getPlayerName(playerId)}${verb}「${card.name}」${stackInfo}${curseInfo}${markInfoText}`;
        const oppMainMsg = `【系统】${getPlayerName(playerId)}${verb}「${card.name}」${stackInfo}${curseInfo}${oppMarkInfoText}`;
        if (window._graveUseInProgress) {
          // 从坟场使用：由坟场逻辑统一播报，这里不重复
        } else if (window._searchUseInProgress) {
          // 从检索使用：由检索逻辑统一播报，这里不重复
        } else if (window._bondUseInProgress) {
          // 协战牌分化使用：由 Bond 统一播报「使用了协战牌「xx」——「yy」」，这里不重复
        } else if (typeof startMessageGroup === 'function') {
          startMessageGroup(mainMsg, window.getFoodNote ? window.getFoodNote(card) : null, oppMainMsg);
        } else {
          broadcastSystemMsg(mainMsg, undefined, { oppText: oppMainMsg });
        }

        const dbCard = CardDB.lookupExact(card.name, playerId);
        let animTarget = null;

        // 1) 形态牌：自动结附到所属式神
        if (dbCard && dbCard.type === 'form' && dbCard.owner) {
          const zone = getPlayerZone(playerId);
          if (zone) {
            const slots = zone.querySelectorAll('.card-slot');
            for (const slot of slots) {
              if (slot.querySelector('.card-name')?.value === dbCard.owner) {
                const oldForm = slot._formName || '';
                if (typeof window.equipFormOnSlot === 'function') {
                  window.equipFormOnSlot(slot, dbCard.name, dbCard.attack || 0, dbCard.hp || 0, dbCard.effect || '');
                } else {
                  slot._formName = dbCard.name;
                  slot._formAtk = dbCard.attack || 0;
                  slot._formHp = dbCard.hp || 0;
                  slot._formAbility = dbCard.effect || '';
                  syncSlotToPeer(slot);
                  if (typeof autoUpdateSlotImage === 'function') autoUpdateSlotImage(slot);
                  if (typeof renderFormBadge === 'function') renderFormBadge(slot);
                }
                const replaceMsg = oldForm ? `（替换了原有形态「${oldForm}」）` : '';
                broadcastSystemMsg(`【系统】${getPlayerName(playerId)}为「${dbCard.owner}」结附了形态「${dbCard.name}」${replaceMsg}`);
                animTarget = slot;
                break;
              }
            }
          }
        }

        // 2) 幻境牌：创建幻境条目
        if (dbCard && dbCard.type === 'realm') {
          const zone = getPlayerZone(playerId);
          if (zone) {
            const panel = zone.querySelector('.effects-panel');
            const item = createEffectItem();
            item.querySelector('.effect-name').value = dbCard.name;
            item.querySelector('.effect-value').value = String(dbCard.durability);
            panel.appendChild(item);
            syncEffectsState(playerId);
            broadcastSystemMsg(`${getPlayerName(playerId)}展开了幻境「${dbCard.name}」（耐久${dbCard.durability}）`);
            animTarget = item;
          }
        }

        // 3) 觉醒牌（含法术型和幻境型）：自动设置觉醒标记和永久属性
        if (dbCard && dbCard.awakened && (dbCard.type === 'spell' || dbCard.type === '法术' || dbCard.type === 'realm')) {
          const zone = getPlayerZone(playerId);
          if (zone) {
            const slots = zone.querySelectorAll('.card-slot');
            for (const slot of slots) {
              const slotName = slot.querySelector('.card-name')?.value;
              if (slotName === dbCard.owner) {
                slot.classList.add('awakened');
                if (typeof recordPermBase === 'function') recordPermBase(slot);
                const oldAtk = typeof calcPermAtk === 'function' ? calcPermAtk(slot) : 0;
                const oldHp = typeof calcPermHp === 'function' ? calcPermHp(slot) : 0;
                if (!slot._permAtkMods) slot._permAtkMods = [];
                if (!slot._permHpMods) slot._permHpMods = [];
                const awakenSource = dbCard.name.includes('觉醒') ? dbCard.name : `${dbCard.name}（觉醒）`;
                if (typeof addPermStatMod === 'function') {
                  // 同来源 + 同攻击 + 同生命 → 叠层 ×N；数值不同则新增一条
                  addPermStatMod(slot, awakenSource, dbCard.atkBonus || 0, dbCard.hpBonus || 0);
                } else {
                  slot._permAtkMods.push({ source: awakenSource, value: dbCard.atkBonus || 0, layers: 1 });
                  slot._permHpMods.push({ source: awakenSource, value: dbCard.hpBonus || 0, layers: 1 });
                }
                if (typeof applyPermStats === 'function') applyPermStats(slot, oldAtk, oldHp);
                // 提取觉醒后的能力描述（"觉醒："之后的全部文本）
                const rawEffect = dbCard.effect || '';
                const awakenIdx = rawEffect.indexOf('觉醒：');
                if (awakenIdx >= 0) {
                  slot._permAbility = rawEffect.slice(awakenIdx + 3).trim();
                } else {
                  slot._permAbility = rawEffect;
                }
                syncSlotToPeer(slot);
                if (typeof SwitchMgr !== 'undefined' && typeof SwitchMgr.syncSharedPerm === 'function') SwitchMgr.syncSharedPerm(slot);
                if (typeof autoUpdateSlotImage === 'function') autoUpdateSlotImage(slot);
                broadcastSystemMsg(`【系统】${getPlayerName(playerId)}为「${slotName}」使用了觉醒「${dbCard.name}」`);
                if (!animTarget) animTarget = slot;
                break;
              }
            }
          }
        }

        // 4) 使用牌动画：飞行→翻转→预展示（如果有目标则追加飞行到目标阶段）
        if (typeof CardFlight !== 'undefined') {
          CardFlight.playUseCardAnim(playerId, card, { targetEl: animTarget });
        }
        // 若卡牌有灵咒，转移到战场同名卡牌槽
        if (card.curses && card.curses.length) {
          const zone = getPlayerZone(playerId);
          if (zone) {
            const slots = zone.querySelectorAll('.card-slot');
            for (const slot of slots) {
              const slotName = slot.querySelector('.card-name').value;
              if (slotName === card.name) {
                const slotCurses = getSlotCurses(slot);
                card.curses.forEach(sc => {
                  const exist = slotCurses.find(c => c.name === sc.name);
                  if (exist) { exist.layers += sc.layers; }
                  else { slotCurses.push({ name: sc.name, layers: sc.layers }); }
                });
                setSlotCurses(slot, slotCurses);
                syncSlotToPeer(slot);
                break;
              }
            }
          }
        }

        // 【消息分组】结束：渲染可展开的消息组
        if (typeof endMessageGroup === 'function') {
          endMessageGroup();
        }
      } else {
        // 弃置：普通消息，不分组
        broadcastSystemMsg(`【系统】${getPlayerName(playerId)}${verb}「${card.name}」`);
        // 弃牌动画：P1向下、P2向上飞150px
        if (typeof CardFlight !== 'undefined') {
          const handBtn = CardFlight.getPlayerBtn(playerId, 'hand');
          if (handBtn) {
            const r = handBtn.getBoundingClientRect();
            const tgtY = playerId === '2' ? r.top - 150 : r.bottom + 150;
            CardFlight.fly(handBtn, { x: r.left + r.width / 2, y: tgtY }, { arcHeight: 20, duration: 0.45 });
            // 联机广播弃牌动画
            if (typeof CardFlight._broadcastAnim === 'function') {
              CardFlight._broadcastAnim({ action: 'fly-single', playerId, fromType: 'hand', toCoord: { x: r.left + r.width / 2, y: tgtY }, opts: { arcHeight: 20, duration: 0.45 } });
            }
          }
        }
      }
    }

    function insertCardAtRandomPosition(deck, card) {
      const index = Math.floor(Math.random() * (deck.length + 1));
      deck.splice(index, 0, card);
    }

    /** 将手牌中的某张牌放回牌库随机位置 */
    function moveToDeckFromHand(playerId, cardId) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof isMyZone === 'function' && !isMyZone(playerId)) return;
      const state = getPlayerCardState(playerId);
      const index = state.hand.findIndex(card => card.id === cardId);
      if (index === -1) return;
      const [card] = state.hand.splice(index, 1);
      // 回牌库：离手即清标记（先把文本取出来放进消息）
      const markInfoText = (typeof BlessSeal !== 'undefined' && BlessSeal.markSuffix) ? BlessSeal.markSuffix(card) : '';
      const oppMarkInfoText = (markInfoText && typeof BlessSeal !== 'undefined' && BlessSeal.markSuffix)
        ? BlessSeal.markSuffix(card, { publicOnly: true }) : markInfoText;
      if (typeof BlessSeal !== 'undefined' && BlessSeal.clearMarks) BlessSeal.clearMarks(card);
      insertCardAtRandomPosition(state.deck, card);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}将「${card.name}」从手牌放回了牌库${markInfoText}`, undefined, {
        oppText: `【系统】${getPlayerName(playerId)}将「${card.name}」从手牌放回了牌库${oppMarkInfoText}`,
      });
      // 飞行动画：手牌 → 牌库
      if (typeof CardFlight !== 'undefined') {
        CardFlight.flyAndBroadcast(playerId, 'hand', 'deck');
      }
    }

    /** 从牌库弃置一张牌（按ID），带动画 */
    function discardFromDeckById(playerId, cardId) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof isMyZone === 'function' && !isMyZone(playerId)) return;
      const state = getPlayerCardState(playerId);
      const idx = state.deck.findIndex(c => c && c.id === cardId);
      if (idx === -1) return;
      const [card] = state.deck.splice(idx, 1);
      if (!state.grave) state.grave = [];
      state.grave.push(card);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      if (typeof window.refreshGraveButtons === 'function') window.refreshGraveButtons();
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}从牌库弃置了「${card.name}」`);
      // 弃牌动画：从牌库按钮飞出
      _playDiscardAnim(playerId);
    }

    /** 从牌库弃置一张牌（按牌名，用于牌表，同名牌随机一张），带动画 */
    function discardFromDeckByName(playerId, cardName) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof isMyZone === 'function' && !isMyZone(playerId)) return;
      const state = getPlayerCardState(playerId);
      const idx = _randomDeckIndexOf(playerId, cardName);
      if (idx === -1) return;
      const [card] = state.deck.splice(idx, 1);
      if (!state.grave) state.grave = [];
      state.grave.push(card);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      if (typeof window.refreshGraveButtons === 'function') window.refreshGraveButtons();
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}从牌库弃置了「${cardName}」`);
      _playDiscardAnim(playerId);
    }

    /** 在牌库里随机挑一张该牌名的牌（同名牌多张时不固定取最靠前的；返回下标，找不到 -1） */
    function _randomDeckIndexOf(playerId, cardName) {
      const deck = (getPlayerCardState(playerId).deck || []);
      const hits = [];
      for (let i = 0; i < deck.length; i++) {
        const c = deck[i];
        if (c && typeof c === 'object' && c.name === cardName) hits.push(i);
      }
      if (!hits.length) return -1;
      return hits[Math.floor(Math.random() * hits.length)];
    }

    /** 从牌库抽一张指定牌名的牌到手牌（同名牌随机一张；具体牌名仅自己可见） */
    function drawFromDeckByName(playerId, cardName) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof isMyZone === 'function' && !isMyZone(playerId)) return;
      const state = getPlayerCardState(playerId);
      const idx = _randomDeckIndexOf(playerId, cardName);
      if (idx === -1) return;
      const [card] = state.deck.splice(idx, 1);
      pushCardToHand(playerId, card);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}抽了一张牌`);
      if (typeof addSystemChatMessage === 'function') {
        addSystemChatMessage(`【系统】从牌库抽取了「${cardName}」（此信息仅你可见）`);
      }
      // 飞行动画：牌库 → 手牌
      if (typeof CardFlight !== 'undefined') {
        CardFlight.flyAndBroadcast(playerId, 'deck', 'hand');
      }
    }

    /** 从牌库直接使用一张指定牌名的牌（同名牌随机一张；走「手牌使用」同一套逻辑） */
    function useFromDeckByName(playerId, cardName) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof isMyZone === 'function' && !isMyZone(playerId)) return;
      const state = getPlayerCardState(playerId);
      const idx = _randomDeckIndexOf(playerId, cardName);
      if (idx === -1) return;
      const [card] = state.deck.splice(idx, 1);
      // 先静静放进手牌，再走「使用」那套（含播报/动画/幻境自动加入/协战分化）
      state.hand.push(card);
      const useNow = () => removeFromHand(playerId, card.id, 'use');
      if (window.Bond && Bond.tryUse(playerId, card, useNow)) return;
      useNow();
    }

    /** 删除牌库所有卡牌（不进坟场）：适用于导入卡组导错了想重新导入 */
    function clearDeck(playerId) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof isMyZone === 'function' && !isMyZone(playerId)) return;
      const state = getPlayerCardState(playerId);
      const n = (state.deck || []).length;
      if (!n) return;
      state.deck = [];              // 直接清空，不进坟场
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}删除了牌库里的全部 ${n} 张牌（不进坟场）`);
    }

    /** 弃牌动画：卡牌从牌库按钮飞出 */
    function _playDiscardAnim(playerId) {
      if (typeof CardFlight === 'undefined') return;
      const deckBtn = CardFlight.getPlayerBtn(playerId, 'deck');
      if (!deckBtn) return;
      const r = deckBtn.getBoundingClientRect();
      const tgtY = playerId === '2' ? r.top - 150 : r.bottom + 150;
      CardFlight.fly(deckBtn, { x: r.left + r.width / 2, y: tgtY }, { arcHeight: 20, duration: 0.45 });
      // 联机广播
      if (typeof CardFlight._broadcastAnim === 'function') {
        CardFlight._broadcastAnim({ action: 'fly-single', playerId, fromType: 'deck', toCoord: { x: r.left + r.width / 2, y: tgtY }, opts: { arcHeight: 20, duration: 0.45 } });
      }
    }

    function shuffleDeck(playerId) {
      const state = getPlayerCardState(playerId);
      if (!state.deck.length) {
        broadcastSystemMsg(`【系统】${getPlayerName(playerId)}试图洗牌，但牌库为空`);
        return;
      }
      shuffleCards(state.deck);
      // 洗牌后：清除该牌库相关的占卜/命运抉择揭示，变回未知
      Object.keys(playerRevealedCards).forEach(function(k) { delete playerRevealedCards[k]; });
      Object.keys(playerFateRevealedCards).forEach(function(k) { delete playerFateRevealedCards[k]; });
      if (isConnected() && typeof sendToPeer === 'function') {
        // 同步清空双方已揭示记录（占卜/命运抉择揭示存在服务端状态里）
        ['1', '2'].forEach(function(pid) {
          sendToPeer({ type: 'revealed-cards', playerId: pid, cardIds: [] });
          sendToPeer({ type: 'fate-revealed-cards', playerId: pid, cardIds: [] });
        });
      }
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      if (typeof syncDeckStateForce === 'function') syncDeckStateForce(playerId); else syncDeckState(playerId);
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}洗了牌库`);
      // 洗牌动画
      if (typeof CardFlight !== 'undefined') {
        CardFlight.shuffleDeckAnim(playerId);
      }
    }

    // ---- 占卜系统 ----
    let divineContext = null; // { playerId, topGroup:[], bottomGroup:[], restDeck:[], x }
    let divineTempOpId = null; // 操作者ID（辅助对方时）

    const divineOverlay = document.getElementById('divine-dialog-overlay');
    const divineXRow = document.getElementById('divine-x-row');
    const divineXInput = document.getElementById('divine-x-input');
    const divineMain = document.getElementById('divine-main');
    const divineTopList = document.getElementById('divine-top-list');
    const divineBottomList = document.getElementById('divine-bottom-list');
    // 手机端：拦截占卜弹窗上的滑动，防止滚动穿透到背后的战场
    if (!window._divineOverlayTouchBound) {
      window._divineOverlayTouchBound = true;
      const divineOverlayEl = document.getElementById('divine-dialog-overlay');
      if (divineOverlayEl) {
        divineOverlayEl.addEventListener('touchmove', function(e) {
          // 弹窗内部允许滚动（弹窗自身可滚），弹窗外区域拦截，防止带动战场
          if (e.target.closest && e.target.closest('.divine-dialog')) return;
          e.preventDefault();
        }, { passive: false });
      }
    }
    const divineActions = document.getElementById('divine-actions');
    const divineTitle = document.getElementById('divine-dialog-title');

    /** 步骤1：弹出占卜X输入框 */
    function openDivineXPrompt(playerId, operatorId) {
      const state = getPlayerCardState(playerId);
      if (!state.deck.length) {
        broadcastSystemMsg(`【系统】${getPlayerName(playerId)}试图占卜，但牌库为空`);
        return;
      }
      // 存储操作者信息
      divineTempOpId = operatorId || playerId;
      divineXRow.hidden = false;
      divineMain.hidden = true;
      // 未占卜前：底部只显示可点的「取消」；「确认占卜」等牌展示后才出现
      divineActions.hidden = false;
      const divineConfirmBtn = document.getElementById('divine-confirm');
      const divineCancelBtn = document.getElementById('divine-cancel');
      if (divineConfirmBtn) divineConfirmBtn.hidden = true;
      if (divineCancelBtn) divineCancelBtn.disabled = false;
      // 未占卜前：数量输入框（可改、显示）、「🔮 确认」与快捷占卜按钮都显示；标题恢复纯文本
      divineXInput.disabled = false;
      divineXInput.hidden = false;
      const xLabel = document.getElementById('divine-x-label');
      if (xLabel) xLabel.textContent = '占卜数量：';
      const xConfirmBtn = document.getElementById('divine-x-confirm');
      const quickRow = document.querySelector('.divine-quick-row');
      if (xConfirmBtn) xConfirmBtn.hidden = false;
      if (quickRow) quickRow.hidden = false;
      divineTitle.textContent = `🔮 占卜 — ${getPlayerName(playerId)}`;
      divineXInput.max = state.deck.length;
      divineXInput.value = Math.min(8, state.deck.length);
      divineOverlay.hidden = false;
      // 不自动聚焦输入框：打开弹窗时不进入输入模式（手机端也不会自动顶起软键盘），点输入框才聚焦
      // 快捷占卜：点「1 张 ~ 6 张」直接开始占卜（牌库不够就按牌库数夹取）
      document.querySelectorAll('.divine-quick-btn').forEach(btn => {
        btn.onclick = () => {
          const x = parseInt(btn.dataset.divineX, 10) || 1;
          startDivine(playerId, Math.min(x, state.deck.length));
        };
      });
      // 绑定一次性事件
      document.getElementById('divine-x-confirm').onclick = () => {
        const x = parseInt(divineXInput.value, 10);
        if (isNaN(x) || x < 1) { divineXInput.value = 1; return; }
        const clampedX = Math.min(x, state.deck.length);
        startDivine(playerId, clampedX);
      };
      // Enter 键确认，Esc 取消
      divineXInput.onkeydown = (e) => {
        if (e.key === 'Enter') document.getElementById('divine-x-confirm').click();
        if (e.key === 'Escape') closeDivineDialog(true);
      };
    }

    /** 步骤2：取牌库顶X张副本，展示占卜操作界面（不修改真实牌库，确认后才应用） */
    function startDivine(playerId, x) {
      const state = getPlayerCardState(playerId);
      if (!state.deck.length || x < 1) { closeDivineDialog(false); return; }
      const clampedX = Math.min(x, state.deck.length);
      // 复制顶部X张（深拷贝，避免引用问题）
      const divineCards = state.deck.slice(0, clampedX).map(c => ({
        id: c.id,
        name: c.name,
        curses: c.curses ? c.curses.map(cur => ({ name: cur.name, layers: cur.layers })) : [],
      }));
      // 标记这些牌为"已占卜揭示"（自己的牌库占卜后也能看到）
      const viewerId = getViewerPlayerId();
      if (!playerRevealedCards[viewerId]) playerRevealedCards[viewerId] = new Set();
      divineCards.forEach(c => playerRevealedCards[viewerId].add(c.id));
      // 同步到服务器（占卜揭示持久化，单人房/联机刷新重连后都能恢复；isConnected 只在进房后才挂到 window，必须带 typeof 守卫）
      if (typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'revealed-cards', playerId: viewerId, cardIds: [...playerRevealedCards[viewerId]] });
      }
      divineContext = {
        playerId,
        topGroup: divineCards,
        bottomGroup: [],
        x: clampedX,
        operatorId: divineTempOpId || playerId,
      };
      divineTempOpId = null;
      // UI切换：保留「占卜数量」一行（用文字显示本次数量），隐藏输入框、小确认和快捷占卜
      divineXRow.hidden = false;
      divineXInput.value = String(clampedX);
      divineXInput.disabled = true;
      divineXInput.hidden = true;                       // 输入框换成纯文字展示
      const xLabel = document.getElementById('divine-x-label');
      if (xLabel) xLabel.textContent = `占卜数量：${clampedX}张`;
      const xConfirmBtn = document.getElementById('divine-x-confirm');
      const quickRow = document.querySelector('.divine-quick-row');
      if (xConfirmBtn) xConfirmBtn.hidden = true;
      if (quickRow) quickRow.hidden = true;
      divineMain.hidden = false;
      divineActions.hidden = false;
      // 已展示占卜牌后：取消按钮置灰（不能取消），只显示并允许「确认占卜」
      const divineCancelBtn = document.getElementById('divine-cancel');
      if (divineCancelBtn) divineCancelBtn.disabled = true;
      const divineConfirmBtn = document.getElementById('divine-confirm');
      if (divineConfirmBtn) divineConfirmBtn.hidden = false;
      divineTitle.textContent = `🔮 占卜 ${clampedX} — ${getPlayerName(playerId)}`;
      renderDivineLists();
      const opId = divineContext.operatorId;
      const isHelp = opId !== playerId;
      const tgtName = getPlayerName(playerId);
      const opName = getPlayerName(opId);
      const startMsg = isHelp
        ? `【系统】${opName}为${tgtName}开始占卜${clampedX}..`
        : `【系统】${tgtName}进行了占卜${clampedX}`;
      broadcastSystemMsg(startMsg);
    }

    // ---- 拖拽状态 ----
    let dragData = null; // { cardId, sourceGroup }

    /** 渲染顶部/底部两组卡牌 */
    function renderDivineLists() {
      if (!divineContext) return;
      const { topGroup, bottomGroup } = divineContext;
      // 顶部组
      divineTopList.innerHTML = '';
      topGroup.forEach((card, index) => {
        divineTopList.appendChild(createDivineCardItem(card, index, 'top'));
      });
      // 底部组
      divineBottomList.innerHTML = '';
      bottomGroup.forEach((card, index) => {
        divineBottomList.appendChild(createDivineCardItem(card, index, 'bottom'));
      });
    }

    /** 创建单个占卜卡牌条目（纯拖拽排序，无按钮） */
    function createDivineCardItem(card, index, group) {
      const item = document.createElement('div');
      item.className = 'divine-card-item';
      item.draggable = true;
      item.dataset.cardId = card.id;
      item.dataset.group = group;

      // ---- 拖拽事件 ----
      item.addEventListener('dragstart', (e) => {
        dragData = { cardId: card.id, sourceGroup: group };
        item.classList.add('divine-card-item--dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify(dragData));
      });
      item.addEventListener('dragend', () => {
        item.classList.remove('divine-card-item--dragging');
        dragData = null;
        document.querySelectorAll('.divine-card-item--drag-over, .divine-card-item--drag-before, .divine-card-item--drag-after').forEach(el => {
          el.classList.remove('divine-card-item--drag-over', 'divine-card-item--drag-before', 'divine-card-item--drag-after');
        });
      });
      item.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        item.parentElement.querySelectorAll('.divine-card-item--drag-over, .divine-card-item--drag-before, .divine-card-item--drag-after').forEach(el => {
          el.classList.remove('divine-card-item--drag-over', 'divine-card-item--drag-before', 'divine-card-item--drag-after');
        });
        const rect = item.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (e.clientY < midY) {
          item.classList.add('divine-card-item--drag-before');
        } else {
          item.classList.add('divine-card-item--drag-after');
        }
      });
      item.addEventListener('dragleave', (e) => {
        item.classList.remove('divine-card-item--drag-before', 'divine-card-item--drag-after');
      });
      item.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        item.classList.remove('divine-card-item--drag-before', 'divine-card-item--drag-after');
        if (!dragData) return;
        const { cardId: srcId, sourceGroup: srcGroup } = dragData;
        if (srcId === card.id) return;
        const rect = item.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const insertBefore = e.clientY < midY;
        handleDivineDrop(srcId, srcGroup, group, card.id, insertBefore);
      });

      // 拖拽手柄图标
      const handle = document.createElement('span');
      handle.className = 'divine-card-item__handle';
      handle.textContent = '⋮⋮';
      handle.draggable = false;
      item.appendChild(handle);

      // 卡牌名称
      const nameEl = document.createElement('span');
      nameEl.className = 'divine-card-item__name';
      nameEl.textContent = card.name;
      nameEl.draggable = false;
      item.appendChild(nameEl);

      // 灵咒标签（占卜揭示了灵咒归属）
      if (card.curses && card.curses.length) {
        const cursesEl = document.createElement('span');
        cursesEl.className = 'divine-card-item__curses';
        cursesEl.draggable = false;
        card.curses.forEach(c => {
          const tag = document.createElement('span');
          tag.className = 'divine-curse-tag';
          tag.textContent = '⛓️' + c.name + curseQtyText(c.layers);
          cursesEl.appendChild(tag);
        });
        item.appendChild(cursesEl);
      }

      return item;
    }

    /** 处理拖拽放置：将 srcId 从 srcGroup 移到 dstGroup，插入到 targetId 之前或之后 */
    function handleDivineDrop(srcId, srcGroup, dstGroup, targetId, insertBefore) {
      if (!divineContext) return;
      const srcArr = srcGroup === 'top' ? divineContext.topGroup : divineContext.bottomGroup;
      const dstArr = dstGroup === 'top' ? divineContext.topGroup : divineContext.bottomGroup;
      const srcIdx = srcArr.findIndex(c => c.id === srcId);
      if (srcIdx === -1) return;
      const [card] = srcArr.splice(srcIdx, 1);
      // 如果同组且目标在源之后（且源已被移除），需要调整索引
      let targetIdx = dstArr.findIndex(c => c.id === targetId);
      if (targetIdx === -1) { dstArr.push(card); renderDivineLists(); return; }
      if (srcGroup === dstGroup && srcIdx < targetIdx) {
        targetIdx -= 1; // 源移除后目标索引左移
      }
      const insertIdx = insertBefore ? targetIdx : targetIdx + 1;
      dstArr.splice(insertIdx, 0, card);
      renderDivineLists();
    }

    /** 为空的拖放区域绑定事件（允许拖到空白处追加到末尾） */
    function setupDivineDropZone(listEl, group) {
      listEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        listEl.classList.add('divine-section__body--drag-over');
      });
      listEl.addEventListener('dragleave', (e) => {
        if (e.target === listEl) listEl.classList.remove('divine-section__body--drag-over');
      });
      listEl.addEventListener('drop', (e) => {
        e.preventDefault();
        listEl.classList.remove('divine-section__body--drag-over');
        if (!dragData) return;
        // 只有当直接拖到空白区域（不是某个item上）时才追加到末尾
        if (e.target === listEl || e.target.classList.contains('divine-section__body')) {
          const { cardId: srcId, sourceGroup: srcGroup } = dragData;
          if (srcGroup === group) return; // 同组拖到空白区，无变化
          handleDivineDropToEnd(srcId, srcGroup, group);
        }
      });
    }

    function handleDivineDropToEnd(srcId, srcGroup, dstGroup) {
      if (!divineContext || srcGroup === dstGroup) return;
      const srcArr = srcGroup === 'top' ? divineContext.topGroup : divineContext.bottomGroup;
      const dstArr = dstGroup === 'top' ? divineContext.topGroup : divineContext.bottomGroup;
      const srcIdx = srcArr.findIndex(c => c.id === srcId);
      if (srcIdx === -1) return;
      const [card] = srcArr.splice(srcIdx, 1);
      dstArr.push(card);
      renderDivineLists();
    }

    // ── 手机端：触摸拖动占卜卡牌排序（HTML5 拖拽在触屏上不可用） ──
    const DIVINE_MQ = window.matchMedia('(max-width: 768px)');
    let _divineDrag = null;
    let _divineDragRaf = null;
    function _divineDragClear() {
      if (_divineDrag && _divineDrag.ghost) _divineDrag.ghost.remove();
      _divineDrag = null;
      if (_divineDragRaf) { cancelAnimationFrame(_divineDragRaf); _divineDragRaf = null; }
      document.querySelectorAll('.divine-card-item--dragging').forEach(x => x.classList.remove('divine-card-item--dragging'));
      document.querySelectorAll('.divine-card-item--drag-before, .divine-card-item--drag-after, .divine-card-item--drag-over').forEach(x => {
        x.classList.remove('divine-card-item--drag-before', 'divine-card-item--drag-after', 'divine-card-item--drag-over');
      });
      document.querySelectorAll('.divine-section__body--drag-over').forEach(x => x.classList.remove('divine-section__body--drag-over'));
    }
    divineMain.addEventListener('pointerdown', function(e) {
      if (!DIVINE_MQ.matches) return;
      const item = e.target.closest ? e.target.closest('.divine-card-item') : null;
      if (!item) return;
      _divineDragClear();
      _divineDrag = {
        srcId: item.dataset.cardId, srcGroup: item.dataset.group,
        pointerId: e.pointerId, dragging: false, ghost: null,
        startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
      };
    }, true);
    if (!window._divineMobileDragBound) {
      window._divineMobileDragBound = true;
      document.addEventListener('pointermove', function(e) {
        if (!_divineDrag || e.pointerId !== _divineDrag.pointerId) return;
        if (!_divineDrag.dragging) {
          if (Math.hypot(e.clientX - _divineDrag.startX, e.clientY - _divineDrag.startY) < 10) return;
          _divineDrag.dragging = true;
          const src = document.querySelector('.divine-card-item[data-card-id="' + _divineDrag.srcId + '"]');
          if (src) {
            src.classList.add('divine-card-item--dragging');
            const ghost = src.cloneNode(true);
            ghost.classList.remove('divine-card-item--dragging', 'divine-card-item--drag-before', 'divine-card-item--drag-after', 'divine-card-item--drag-over');
            ghost.style.cssText = 'position:fixed;left:0;top:0;width:' + src.offsetWidth + 'px;z-index:2500;pointer-events:none;opacity:0.92;transform:translate3d(0,0,0);will-change:transform;';
            document.body.appendChild(ghost);
            _divineDrag.ghost = ghost;
          }
        }
        if (!_divineDrag.ghost) return;
        _divineDrag.lastX = e.clientX;
        _divineDrag.lastY = e.clientY;
        if (!_divineDragRaf) {
          _divineDragRaf = requestAnimationFrame(function() {
            _divineDragRaf = null;
            if (!_divineDrag || !_divineDrag.ghost) return;
            _divineDrag.ghost.style.transform = 'translate3d(' + (_divineDrag.lastX + 10) + 'px,' + (_divineDrag.lastY + 10) + 'px,0)';
            // 高亮插入位置（黄线）
            document.querySelectorAll('.divine-card-item--drag-before, .divine-card-item--drag-after, .divine-card-item--drag-over, .divine-section__body--drag-over').forEach(x => {
              x.classList.remove('divine-card-item--drag-before', 'divine-card-item--drag-after', 'divine-card-item--drag-over', 'divine-section__body--drag-over');
            });
            const el = document.elementFromPoint(_divineDrag.lastX, _divineDrag.lastY);
            const item = el ? el.closest('.divine-card-item') : null;
            if (item && item.dataset.cardId !== _divineDrag.srcId) {
              const r = item.getBoundingClientRect();
              item.classList.add(_divineDrag.lastY < r.top + r.height / 2 ? 'divine-card-item--drag-before' : 'divine-card-item--drag-after');
            } else if (el && el.closest('.divine-section__body')) {
              el.closest('.divine-section__body').classList.add('divine-section__body--drag-over');
            }
          });
        }
      }, true);
      document.addEventListener('pointerup', function(e) {
        if (!_divineDrag || e.pointerId !== _divineDrag.pointerId) return;
        const d = _divineDrag;
        const wasDragging = d.dragging;
        _divineDragClear();
        if (!wasDragging) return;
        // 放置：落点在卡牌上则插入，否则跨组追加到空白组末尾
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const item = el ? el.closest('.divine-card-item') : null;
        const srcIdNum = parseInt(d.srcId, 10);   // dataset 存的是字符串，排序函数按数字比较
        if (item && item.dataset.cardId !== d.srcId) {
          const r = item.getBoundingClientRect();
          const insertBefore = e.clientY < r.top + r.height / 2;
          handleDivineDrop(srcIdNum, d.srcGroup, item.dataset.group, parseInt(item.dataset.cardId, 10), insertBefore);
        } else {
          const body = el ? el.closest('.divine-section__body') : null;
          if (body) {
            const dstGroup = body === divineTopList ? 'top' : 'bottom';
            handleDivineDropToEnd(srcIdNum, d.srcGroup, dstGroup);
          }
        }
      }, true);
      document.addEventListener('pointercancel', function(e) {
        if (!_divineDrag || e.pointerId !== _divineDrag.pointerId) return;
        _divineDragClear();
      }, true);
    }

    // 初始化两个拖放区域（允许跨组拖拽到空白处）
    setupDivineDropZone(divineTopList, 'top');
    setupDivineDropZone(divineBottomList, 'bottom');

    /** 确认占卜：将两组卡牌应用到真实牌库 */
    function confirmDivine() {
      if (!divineContext) return;
      const { playerId, topGroup, bottomGroup, x } = divineContext;
      const state = getPlayerCardState(playerId);
      // 从真实牌库中找到并移除占卜的X张牌（按id匹配）
      const divineIds = new Set();
      topGroup.forEach(c => divineIds.add(c.id));
      bottomGroup.forEach(c => divineIds.add(c.id));
      const remaining = state.deck.filter(c => !divineIds.has(c.id));
      // 重建牌库：顶部组（新顺序） + 剩余牌库 + 底部组（新顺序）
      // 同时把灵咒变更同步回真实卡牌
      const mergedTop = topGroup.map(tc => {
        const real = state.deck.find(rc => rc.id === tc.id);
        if (real) { real.curses = tc.curses; return real; }
        return tc;
      });
      const mergedBottom = bottomGroup.map(bc => {
        const real = state.deck.find(rc => rc.id === bc.id);
        if (real) { real.curses = bc.curses; return real; }
        return bc;
      });
      state.deck = [...mergedTop, ...remaining, ...mergedBottom];
      const savedOpId = divineContext.operatorId || playerId;
      const savedX = divineContext.x;
      divineContext = null;
      closeDivineDialog(false);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      if (typeof syncDeckStateForce === 'function') syncDeckStateForce(playerId); else syncDeckState(playerId);
      const topNames = topGroup.map(c => c.name).join('、') || '（无）';
      const bottomNames = bottomGroup.map(c => c.name).join('、') || '（无）';
      const topCount = topGroup.length;
      const bottomCount = bottomGroup.length;
      const playerName = getPlayerName(playerId);
      const opId = savedOpId;
      const isHelp = opId !== playerId;
      const opName = getPlayerName(opId);
      const xVal = savedX;

      // 操作者和牌主自己看到详细信息（牌名）
      const prefix = isHelp ? `【系统】${opName}完成了对${playerName}的占卜${xVal}` : `【系统】${playerName}完成了占卜`;
      addSystemChatMessage(`${prefix} —— 牌库顶：[${topNames}]，牌库底：[${bottomNames}]`);
      if (window.Undo && Undo.noteMessage) Undo.noteMessage('完成占卜');

      // 其他人（对手/观众）看到摘要信息（只有数量，不知道牌名）
      if (!isSoloMode && typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        const topWord = topCount > 0 ? `${topCount}张` : '0张';
        const bottomWord = bottomCount > 0 ? `${bottomCount}张` : '0张';
        const summaryPrefix = isHelp ? `【系统】${opName}完成了对${playerName}的占卜${xVal}` : `【系统】${playerName}完成了占卜${xVal}`;
        const summaryMsg = `${summaryPrefix}，将${topWord}牌放在了牌库顶，将${bottomWord}牌放在了牌库底`;
        sendToPeer({ type: 'sysmsg', text: summaryMsg });
      }
    }

    /** 关闭占卜对话框（cancel=true 仅提示取消，不删除已揭示记录） */
    function closeDivineDialog(cancel) {
      if (divineContext) {
        const playerName = getPlayerName(divineContext.playerId);
        // 已占卜揭示的牌保持可见（只要不洗牌库，被看过的牌应一直带标签）
        divineContext = null;
        if (cancel) broadcastSystemMsg(`【系统】${playerName}取消了占卜`);
      }
      divineOverlay.hidden = true;
      divineXRow.hidden = false;
      divineMain.hidden = true;
      divineActions.hidden = true;
      // 恢复取消按钮与数量输入框（下次打开占卜时可正常输入/取消；标题也恢复纯文本）
      const divineCancelBtn = document.getElementById('divine-cancel');
      if (divineCancelBtn) divineCancelBtn.disabled = false;
      divineXInput.disabled = false;
      divineXInput.hidden = false;
      const xLabel = document.getElementById('divine-x-label');
      if (xLabel) xLabel.textContent = '占卜数量：';
      const xConfirmBtn = document.getElementById('divine-x-confirm');
      const quickRow = document.querySelector('.divine-quick-row');
      if (xConfirmBtn) xConfirmBtn.hidden = false;
      if (quickRow) quickRow.hidden = false;
      // 清空弹窗内容，下次打开是干净的
      divineTopList.innerHTML = '';
      divineBottomList.innerHTML = '';
      divineXInput.value = '8';
    }

    // 绑定占卜对话框按钮事件
    document.getElementById('divine-confirm').addEventListener('click', confirmDivine);
    document.getElementById('divine-cancel').addEventListener('click', () => closeDivineDialog(true));

    // 不再通过点击遮罩关闭（与其他弹窗行为一致）

    // Esc 关闭
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !divineOverlay.hidden) {
        if (!divineMain.hidden) closeDivineDialog(true);
      }
    });

    /** 数量修正：非数字或小于 1 → 1；超过 99 → 99 */
    function _clampCardQty(v) {
      let q = parseInt(v, 10);
      if (Number.isNaN(q) || q < 1) q = 1;
      if (q > 99) q = 99;
      return q;
    }

    /**
     * 解析卡组文本 → { items:[{name,qty,owner}], official, owners:[式神名] }
     * 支持写法：
     *   ① 每行/空格分隔的裸牌名        ② 卡名xN（x 与 X 均可）
     *   ③ 【式神名】区段                ④ 官方导出文本：卡名 (N)（全/半角括号、空格可有可无）
     * 官方导出文本下：带 (N) 的算「牌 + 张数」；裸名识别为「式神名」（之后的牌都归它），
     * 不导入成卡；例外：裸名是已知牌名且不是已知式神名 → 按 1 张的牌处理（防手滑漏写张数）
     */
    function parseDeckText(text, playerId) {
      // 预处理：「卡名  (2)」合并为「卡名(2)」；全角数字转半角
      const pre = String(text || '')
        .replace(/([^\s【】（）()]+)[ \t]*[（(]\s*([0-9０-９]{1,3})\s*[)）]/g, function (_, nm, num) {
          return nm + '(' + String(num).replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); }) + ')';
        })
        // 「卡名 x2」带空格也合并为「卡名x2」（旧写法习惯带空格；x 后数字到空白/结尾为止）
        .replace(/([^\s【】xX（）()]+)[ \t]+[xX](\d{1,2})(?=\s|$)/g, '$1x$2');
      const rawNames = parseCardLines(pre);
      const out = { items: [], official: false, owners: [] };
      if (!rawNames.length) return out;
      // 出现「卡名(N)」token → 按官方导出文本样式解析
      out.official = rawNames.some(function (t) { return /[（(]\d{1,3}[)）]$/.test(t); });
      const pid = (playerId && String(playerId)) || ((typeof localPlayerId !== 'undefined' && localPlayerId) ? String(localPlayerId) : '1');
      // 已知名判断（官方库 + 玩家库），仅官方样式下的裸名分支用到
      let _libShiSet = null;
      function _isKnownShikigami(name) {
        if (typeof CardDB !== 'undefined' && CardDB.isOfficialShikigami && CardDB.isOfficialShikigami(name)) return true;
        if (_libShiSet === null) {
          _libShiSet = new Set();
          if (typeof CardDB !== 'undefined' && CardDB.getPlayerShikigami) {
            try { CardDB.getPlayerShikigami(pid).forEach(function (s) { if (s && s.name) _libShiSet.add(String(s.name).trim()); }); } catch (e) { /* ignore */ }
          }
        }
        return _libShiSet.has(String(name || '').trim());
      }
      function _isKnownCard(name) {
        if (typeof CardDB === 'undefined') return false;
        if (CardDB.isOfficialName && CardDB.isOfficialName(name)) return true;
        return !!(CardDB.findInPlayerLib && CardDB.findInPlayerLib(pid, name, ''));
      }
      let sectionOwner = '';
      rawNames.forEach(function (tok) {
        const sec = tok.match(/^【(.+)】$/);
        if (sec) { sectionOwner = sec[1].trim(); if (sectionOwner) out.owners.push(sectionOwner); return; }
        if (out.official) {
          // 卡名(N)：官方导出的「牌 + 张数」
          const mn = tok.match(/^(.+?)[（(](\d{1,3})[)）]$/);
          if (mn) { out.items.push({ name: mn[1].trim(), qty: _clampCardQty(mn[2]), owner: sectionOwner }); return; }
        }
        // 卡名xN / XN（两种样式通用）
        const mx = tok.match(/^(.+?)[xX](\d{1,2})$/);
        if (mx) { out.items.push({ name: mx[1].trim(), qty: _clampCardQty(mx[2]), owner: sectionOwner }); return; }
        const name = tok.trim();
        if (!name) return;
        if (out.official) {
          // 官方样式下的裸名：默认当「式神名」（开启新段落，不算牌）；
          // 例外：明显是牌（已知牌名、且不是已知式神名）→ 按 1 张处理
          if (!_isKnownShikigami(name) && _isKnownCard(name)) {
            out.items.push({ name: name, qty: 1, owner: sectionOwner });
            return;
          }
          sectionOwner = name;
          out.owners.push(name);
          return;
        }
        // 普通样式：裸名 = 1 张牌
        out.items.push({ name: name, qty: 1, owner: sectionOwner });
      });
      return out;
    }

    function importDeck(playerId, text) {
      const parsed = parseDeckText(text, playerId);
      if (!parsed.items.length) return;
      // 支持【式神名】区段：区段内未命中的牌优先在玩家库中匹配该式神
      // 支持重复写法：卡名x2 / 卡名X9（x 与 X 均可）＝导入多张；官方导出「卡名 (N)」同样支持
      const myPid = (typeof localPlayerId !== 'undefined' && localPlayerId) ? String(localPlayerId) : '1';
      let unresolvedOwned = 0;    // 未找到，但有式神归属
      let unresolvedLoose = 0;    // 未找到，且无归属
      const missingOwners = new Set();
      const items = [];
      parsed.items.forEach(function(it) {
        let resolved = (typeof CardDB !== 'undefined' && CardDB.isOfficialName) ? CardDB.isOfficialName(it.name) : false;
        if (!resolved && typeof CardDB !== 'undefined' && CardDB.findInPlayerLib) {
          resolved = !!CardDB.findInPlayerLib(myPid, it.name, it.owner);
        }
        if (!resolved) {
          if (it.owner) { unresolvedOwned += it.qty; missingOwners.add(it.owner); }
          else unresolvedLoose += it.qty;
        }
        for (let i = 0; i < it.qty; i++) items.push({ name: it.name, owner: it.owner });
      });
      let bondIgnoredOwners = [];
      const cards = shuffleCards(items.map(function(it) {
        const c = createCard(it.name);
        const dbc = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(it.name) : null;
        if (dbc && dbc.type === 'bond') {
          // 协战牌归属固定为两名所属式神：【式神名】对它不生效（不写入 owner）
          if (it.owner) bondIgnoredOwners.push(it.name + '（忽略【' + it.owner + '】）');
        } else if (it.owner) {
          c.owner = it.owner;   // 写入式神归属，牌库/悬浮窗可显示
        }
        return c;
      }));
      getPlayerCardState(playerId).deck.push(...cards);
      // 导入卡组时：把卡组里出现的、库里带堆叠的牌名补进本局条目表（只补缺失的键）
      scanStackCardsFor(playerId, cards.map(function (c) { return c.name; }));
      refreshStackLimits(playerId, false);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      let msg = `【系统】${getPlayerName(playerId)}导入了卡组（${cards.length}张）`;
      if (parsed.official && parsed.owners.length) {
        const uniqOwners = [...new Set(parsed.owners)];
        msg += `；按官方导出格式识别到式神：${uniqOwners.slice(0, 4).join('、')}${uniqOwners.length > 4 ? ' 等' : ''}（式神名未作为卡牌导入）`;
      }
      if (unresolvedOwned > 0) {
        msg += `；其中 ${unresolvedOwned} 张未在官方库与你的卡库中找到（已按【${[...missingOwners].join('、')}】归属导入）`;
      }
      if (unresolvedLoose > 0) {
        msg += `；另有 ${unresolvedLoose} 张未找到且未标注式神（按无归属导入）`;
      }
      if (bondIgnoredOwners.length) {
        msg += `；协战牌归属固定为两名式神，已忽略【式神名】：${[...new Set(bondIgnoredOwners)].join('、')}`;
      }
      broadcastSystemMsg(msg);
    }

    function addToHand(playerId, text, qty) {
      const name = text.trim();
      if (!name) return;
      const count = Math.max(1, qty || 1);
      for (let i = 0; i < count; i++) {
        pushCardToHand(playerId, createCard(name));
      }
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}将${count}张「${name}」置入了手牌`);
      // 飞行动画
      if (typeof CardFlight !== 'undefined') {
        const addBtn = CardFlight.getPlayerBtn(playerId, 'addHand');
        const handBtn = CardFlight.getPlayerBtn(playerId, 'hand');
        if (addBtn) {
          const r = addBtn.getBoundingClientRect();
          const srcY = playerId === '2' ? r.top - 150 : r.bottom + 150;
          CardFlight.flySeqAndBroadcast(playerId, count, 'addHand', { x: r.left + r.width / 2, y: srcY }, 'hand', { interval: 0.18, arcHeight: 60 });
        }
      }
    }

    // ══════════════════════════════════════════════════════════════
    //  堆叠：本局条目表（每个玩家一份；0 = 墓碑 / 已删除 → 该牌名回到普通牌）
    //  取上限顺序：本叠手动设置 > 本局条目(0=禁用) > 数据库 maxStack
    // ══════════════════════════════════════════════════════════════
    const MAX_STACK_LIMIT = 999;   // 堆叠上限的最大值
    const stackRules = { '1': {}, '2': {} };

    function _stackRuleTable(playerId) {
      const pid = String(playerId == null ? '1' : playerId);
      if (!stackRules[pid]) stackRules[pid] = {};
      return stackRules[pid];
    }

    /** 取本局条目：没这个牌名 → null；0 → 已删除（该牌名回到普通牌） */
    function getStackRule(playerId, name) {
      const t = _stackRuleTable(playerId);
      return Object.prototype.hasOwnProperty.call(t, name) ? t[name] : null;
    }

    /** 写入本局条目（数值非法或 <1 → 记为 0 = 禁用）；会重算该玩家的上限 */
    function setStackRule(playerId, name, limit) {
      if (!name) return;
      const v = parseInt(limit, 10);
      _stackRuleTable(playerId)[name] = (Number.isNaN(v) || v < 1) ? 0 : Math.min(MAX_STACK_LIMIT, v);
      refreshStackLimits(playerId, true);
    }

    /** 删除本局条目 = 该牌名回到普通牌（列表里直接消失，但留 0 值墓碑，防止被自动补回） */
    function removeStackRule(playerId, name, noRefresh) {
      if (!name) return;
      _stackRuleTable(playerId)[name] = 0;
      if (!noRefresh) refreshStackLimits(playerId, true);
    }

    /** 手动新增本局条目（可以被删过的牌名重新加回，默认上限 3） */
    function addStackRule(playerId, name, limit) {
      if (!name) return false;
      const t = _stackRuleTable(playerId);
      const cur = Object.prototype.hasOwnProperty.call(t, name) ? t[name] : null;
      if (cur !== null && cur > 0) return false;   // 列表里已有同名（墓碑不算）
      const v = parseInt(limit, 10);
      t[name] = (Number.isNaN(v) || v < 1) ? 3 : Math.min(MAX_STACK_LIMIT, v);
      refreshStackLimits(playerId, true);
      return true;
    }

    /** 把「库里带堆叠」的牌名补进条目表：只补表里完全没有该键的（删过的/改过的不动） */
    function scanStackCardsFor(playerId, names) {
      const t = _stackRuleTable(playerId);
      let added = 0;
      (names || []).forEach(function (n) {
        if (!n || Object.prototype.hasOwnProperty.call(t, n)) return;
        const db = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(n) : null;
        const max = (db && db.maxStack) ? db.maxStack : 0;
        if (max > 0) { t[n] = Math.min(MAX_STACK_LIMIT, max); added++; }
      });
      return added;
    }

    /** 官方牌（含中立）里带堆叠的 → 补进双方条目表（卡牌库就绪后跑一次）
     *  DIY 卡不算：开局默认只补「官方」牌；DIY 的带堆叠牌在导入卡组时才会算（scanStackCardsFor） */
    function scanOfficialStackCards() {
      if (typeof CardDB === 'undefined' || !CardDB.getAll) return 0;
      let added = 0;
      (CardDB.getAll() || []).forEach(function (c) {
        if (!c || !c.name || c._custom || c._lib) return;      // 玩家卡库里的不算
        const author = String(c.author || '官方').trim();
        if (author && author !== '官方') return;               // DIY 卡（作者栏有值）不算
        if (!(c.maxStack > 0)) return;
        added += scanStackCardsFor('1', [c.name]);
        added += scanStackCardsFor('2', [c.name]);
      });
      // 卡库就绪后总是全量重算一次：把开局卡库还没就绪时按不到数据的牌补上
      refreshStackLimits('1', false);
      refreshStackLimits('2', false);
      return added;
    }

    /**
     * 断线重连 / 刷新页面后：从「牌身上的堆叠标记」反推本局条目表
     * （服务器只存牌，不存规则表；标记反推能拿回绝大多数设置，含 0 值墓碑）
     *  · 非手动（跟随中）+ _maxStack > 0  → 该牌名本局上限 = _maxStack
     *  · 非手动 + _maxStack = 0、且卡牌数据里本来能堆叠 → 记 0（本局禁用/删过）
     *  只补「表里还没有的牌名」，不覆盖任何已有设置
     */
    function rebuildStackRulesFromCards(playerId) {
      const pid = String(playerId == null ? '1' : playerId);
      const t = _stackRuleTable(pid);
      const dbReady = !(typeof CardDB !== 'undefined' && CardDB.isReady && !CardDB.isReady());
      const seen = {};
      let added = 0;
      const add = function (card) {
        if (!card || !card.name || card._maxStackManual) return;          // 手动设过的不参与反推
        const n = card.name;
        if (Object.prototype.hasOwnProperty.call(t, n) || seen[n]) return;
        const stamp = card._maxStack || 0;
        if (stamp > 0) { t[n] = Math.min(MAX_STACK_LIMIT, stamp); seen[n] = 1; added++; return; }
        if (!dbReady) return;                                             // 卡库没好，分辨不出「本局禁用」
        const db = CardDB.lookupExact(n);
        if (db && db.maxStack > 0) { t[n] = 0; seen[n] = 1; added++; }     // 本来能堆叠现在标记是 0 → 墓碑
      };
      const st = getPlayerCardState(pid);
      if (st) {
        (st.hand || []).forEach(add);
        (st.deck || []).forEach(add);
        (st.grave || []).forEach(add);
      }
      if (typeof oracleHands !== 'undefined' && Array.isArray(oracleHands[pid])) {
        oracleHands[pid].forEach(add);
      }
      return added;
    }

    /** 存档 / 撤销用的快照（含 0 值墓碑） */
    function getStackRulesSnapshot(playerId) {
      const t = _stackRuleTable(playerId);
      const out = {};
      Object.keys(t).forEach(function (k) { out[k] = t[k]; });
      return out;
    }

    /** 还原快照（读旧档没有该字段时传空对象即可，不影响官方默认补全） */
    function setStackRulesSnapshot(playerId, table) {
      const pid = String(playerId == null ? '1' : playerId);
      const out = {};
      if (table && typeof table === 'object') {
        Object.keys(table).forEach(function (k) {
          const v = parseInt(table[k], 10);
          if (!k) return;
          out[k] = (Number.isNaN(v) || v < 1) ? 0 : Math.min(MAX_STACK_LIMIT, v);
        });
      }
      stackRules[pid] = out;
      refreshStackLimits(pid, false);
    }

    /** 重算某玩家所有牌的堆叠上限，并把超出上限的层数压到上限（不拆叠） */
    function refreshStackLimits(playerId, doSync) {
      const pid = String(playerId == null ? '1' : playerId);
      const state = getPlayerCardState(pid);
      if (!state) return;
      // 卡库没就绪：不能按卡牌数据算（否则会把所有牌当成「不能堆叠」把层数压坏），
      // 但「本叠手动 / 本局条目」是本地就知道的 → 照样要生效（旧牌跟着开启堆叠），
      // 只有本局没设置过、也没手动设过的牌才不动（等卡库就绪后会自动全量重算一次）。
      const dbReady = !(typeof CardDB !== 'undefined' && CardDB.isReady && !CardDB.isReady());
      const applyTo = function (card) {
        if (!card || typeof card !== 'object' || !card.name) return;
        if (!dbReady && !card._maxStackManual && getStackRule(pid, card.name) === null) return;
        const lim = getCardMaxStack(pid, card);
        card._maxStack = (lim > 0) ? lim : 0;
        if (lim <= 0) {
          if ((card._stack || 0) > 1) card._stack = 1;   // 层数最低 1
          return;
        }
        if (!card._stack) card._stack = 1;
        if (card._stack > lim) card._stack = lim;        // 超上限：压到上限
      };
      (state.deck || []).forEach(applyTo);
      (state.hand || []).forEach(applyTo);
      (state.grave || []).forEach(applyTo);
      if (typeof oracleHands !== 'undefined' && Array.isArray(oracleHands[pid])) {
        oracleHands[pid].forEach(applyTo);
      }
      if (typeof updateDeckButtons === 'function') updateDeckButtons(pid);
      if (typeof refreshOpenListDialog === 'function') refreshOpenListDialog(pid);
      if (typeof window.refreshGraveButtons === 'function') window.refreshGraveButtons();
      // 开着的坟场弹窗 / 启悟弹窗也跟着刷新（撤销/读档/收到同步也会走到这里）
      if (graveCtx && graveOverlay && !graveOverlay.hidden) _graveRenderList();
      if (typeof window.refreshOracleStackView === 'function') window.refreshOracleStackView(pid);
      // 堆叠管理窗开着时一并刷新
      if (window.StackManage && StackManage.refreshOpen) StackManage.refreshOpen();
      if (doSync) {
        if (window.Undo && Undo.noteSync) Undo.noteSync();
        if (typeof syncDeckStateForce === 'function') syncDeckStateForce(pid);
        else if (typeof syncDeckState === 'function') syncDeckState(pid);
      }
    }

    /** 算卡牌当前有效的堆叠上限：本叠手动设置 > 本局条目（0=禁用）> 数据库 */
    function getCardMaxStack(playerId, card) {
      if (!card || !card.name) return 0;
      // 1) 这一叠手动设过（含「取消这叠的堆叠」：_maxStack 为 0）
      if (card._maxStackManual) {
        const v = parseInt(card._maxStack, 10);
        return (Number.isNaN(v) || v < 1) ? 0 : Math.min(MAX_STACK_LIMIT, v);
      }
      // 2) 本局条目表（0 = 本局禁用 → 不再往下查）
      const rule = getStackRule(playerId, card.name);
      if (rule !== null) return (rule > 0) ? rule : 0;
      // 3) 数据库默认
      const db = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(card.name) : null;
      return (db && db.maxStack) ? Math.min(MAX_STACK_LIMIT, db.maxStack) : 0;
    }

    /** 将卡牌置入手牌，自动处理最大堆叠 */
    function pushCardToHand(playerId, card, fromShop) {
      if (!card || !card.name) return;
      const state = getPlayerCardState(playerId);
      const inMax = getCardMaxStack(playerId, card);   // 新进来这张的上限

      if (inMax > 0) {
        // 从商店购买时，卡牌本身可能已有层数
        let remaining = card._stack || 1;

        // 先填充手牌里已有的同名叠：每叠按它自己的上限（这样手动加过堆叠的那一叠也能继续装）
        const existing = state.hand.filter(hc => hc && hc.name === card.name);
        for (const hc of existing) {
          if (remaining <= 0) break;
          const hcMax = getCardMaxStack(playerId, hc);
          if (hcMax <= 0) continue;                     // 这一叠没有堆叠能力（禁用/未开）
          const cur = hc._stack || 1;
          const space = hcMax - cur;
          if (space <= 0) continue;                     // 这一叠已满
          const add = Math.min(remaining, space);
          hc._stack = cur + add;
          hc._maxStack = hcMax;
          remaining -= add;
        }

        // 剩余的创建新堆叠（每叠不超过上限）
        while (remaining > 0) {
          const stack = Math.min(remaining, inMax);
          const newCard = createCard(card.name);
          newCard._stack = stack;
          newCard._maxStack = inMax;
          newCard._shop = card._shop || false;
          state.hand.push(newCard);
          remaining -= stack;
        }
      } else {
        // 无堆叠（本局禁用/该牌本身不能堆叠）：直接加入，顺手清掉带进来的堆叠标记
        if (card._stack) card._stack = 1;
        card._maxStack = 0;
        state.hand.push(card);
      }
    }

    // 对外暴露（管理窗/存档/撤销/测试用）
    window.getStackRule = getStackRule;
    window.setStackRule = setStackRule;
    window.removeStackRule = removeStackRule;
    window.addStackRule = addStackRule;
    window.scanStackCardsFor = scanStackCardsFor;
    window.scanOfficialStackCards = scanOfficialStackCards;
    window.getStackRulesSnapshot = getStackRulesSnapshot;
    window.rebuildStackRulesFromCards = rebuildStackRulesFromCards;
    /** 退出房间/开新局：清空双方的本局堆叠条目（刷新页面/断线重连不会走到这里） */
    window.resetStackRules = function () {
      setStackRulesSnapshot('1', {});
      setStackRulesSnapshot('2', {});
    };
    window.setStackRulesSnapshot = setStackRulesSnapshot;
    window.refreshStackLimits = refreshStackLimits;
    window.getCardMaxStack = getCardMaxStack;

    // 卡牌库就绪后跑一次「官方堆叠牌 → 本局条目」补全（只补缺失的键）
    (function _waitCardsReadyThenScanStack() {
      let tries = 0;
      const tick = function () {
        if (typeof CardDB !== 'undefined' && CardDB.isReady && CardDB.isReady()) {
          try {
            // 先「从牌上反推」还原本局条目（含墓碑），再补官方默认，最后全量重算
            rebuildStackRulesFromCards('1');
            rebuildStackRulesFromCards('2');
            scanOfficialStackCards();
          } catch (e) { console.warn('[Stack] 开局还原/扫描失败:', e); }
          return;
        }
        if (++tries > 150) return;   // 约 30 秒后放弃
        setTimeout(tick, 200);
      };
      tick();
    })();

    function addToDeck(playerId, text, qty, placement) {
      const name = text.trim();
      if (!name) return;
      const count = Math.max(1, qty || 1);
      const deck = getPlayerCardState(playerId).deck;
      for (let i = 0; i < count; i++) {
        const card = createCard(name);
        if (placement === 'top') deck.unshift(card);
        else if (placement === 'bottom') deck.push(card);
        else insertCardAtRandomPosition(deck, card);
      }
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);
      const placeLabel = placement === 'top' ? '牌库顶' : (placement === 'bottom' ? '牌库底' : '牌库随机位置');
      broadcastSystemMsg(`【系统】${getPlayerName(playerId)}将${count}张「${name}」置入了${placeLabel}`);
      // 飞行动画
      if (typeof CardFlight !== 'undefined') {
        const addDeckBtn = CardFlight.getPlayerBtn(playerId, 'addDeck');
        const deckBtn = CardFlight.getPlayerBtn(playerId, 'deck');
        if (addDeckBtn) {
          const r = addDeckBtn.getBoundingClientRect();
          const srcY = playerId === '2' ? r.top - 150 : r.bottom + 150;
          CardFlight.flySeqAndBroadcast(playerId, count, 'addDeck', { x: r.left + r.width / 2, y: srcY }, 'deck', { interval: 0.18, arcHeight: 60 });
        }
      }
    }

    function handleDeckAction(playerId, action) {
      const playerName = getPlayerName(playerId);
      switch (action) {
        case 'draw':
          drawCard(playerId);
          break;
        case 'hand':
          try { openCardListDialog({ title: `${playerName} 的手牌`, playerId, type: 'hand' }); }
          catch (e) { console.error('[DeckAction] 打开手牌失败:', e); }
          break;
        case 'add-hand':
          openCardTextDialog({
            title: `${playerName} 置入手牌`,
            placeholder: '输入卡牌名称…',
            multiline: false,
            onConfirm: (text, qty) => addToHand(playerId, text, qty),
          });
          break;
        case 'import-deck':
          openCardTextDialog({
            title: `${playerName} 导入卡组`,
            placeholder: '在这里输入或粘贴要导入的卡组…',
            multiline: true,
            hideQuantity: true,
            showHelp: true,
            onConfirm: (text) => importDeck(playerId, text),
          });
          break;
        case 'deck':
          try { openCardListDialog({ title: `${playerName} 的牌库`, playerId, type: 'deck' }); }
          catch (e) { console.error('[DeckAction] 打开牌库失败:', e); }
          break;
        case 'add-deck':
          openCardTextDialog({
            title: `${playerName} 置入牌库`,
            placeholder: '输入卡牌名称…',
            multiline: false,
            deckPlacement: true,
            onConfirm: (text, qty, level, placement) => addToDeck(playerId, text, qty, placement),
          });
          break;
        case 'shuffle-deck':
          // 二次确认，防止误点
          if (window.confirm('确定要洗牌吗？\n洗牌后，已占卜/命运抉择揭示的牌会重新变回未知。')) {
            shuffleDeck(playerId);
          }
          break;
        case 'divine':
          openDivineXPrompt(playerId);
          break;
        default:
          break;
      }
    }

    document.querySelectorAll('.player-zone').forEach(zone => {
      const playerId = zone.dataset.player;
      zone.querySelectorAll('.btn-deck').forEach(btn => {
        btn.addEventListener('click', () => handleDeckAction(playerId, btn.dataset.action));
      });
    });

    document.getElementById('card-text-dialog-cancel').addEventListener('click', closeCardTextDialog);
    document.getElementById('card-text-dialog-confirm').addEventListener('click', confirmCardTextDialog);
    // 导入格式说明抽屉：按钮打开 / ✕与遮罩关闭 / Esc关闭
    (function() {
      const helpBtn = document.getElementById('card-text-help-btn');
      const ov = document.getElementById('import-help-overlay');
      const closeBtn = document.getElementById('import-help-close');
      if (helpBtn) helpBtn.addEventListener('click', () => { if (ov) ov.hidden = false; });
      if (closeBtn) closeBtn.addEventListener('click', () => { if (ov) ov.hidden = true; });
      if (ov) ov.addEventListener('click', (e) => { if (e.target === ov) ov.hidden = true; });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov && !ov.hidden) ov.hidden = true; });
    })();
    // 置入牌库放置按钮（顶/底/随机）与取消
    document.querySelectorAll('.card-text-placement-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!cardTextContext || !cardTextContext.deckPlacement) return;
        const value = cardTextInput.value;
        if (!value.trim()) { closeCardTextDialog(); return; }
        const qtyEl = document.getElementById('card-text-dialog-quantity');
        let qty = parseInt(qtyEl ? qtyEl.value : '1', 10);
        if (isNaN(qty) || qty < 1) qty = 1;
        cardTextContext.onConfirm(value, qty, 1, btn.dataset.placement);
        closeCardTextDialog();
      });
    });
    document.querySelector('.card-text-placement-cancel').addEventListener('click', closeCardTextDialog);
    document.getElementById('card-list-dialog-close').addEventListener('click', closeCardListDialog);

    // ---- 移动牌库：入口按钮 + 弹窗交互 ----
    if (deckMoveListBtn) {
      deckMoveListBtn.addEventListener('click', () => {
        if (!cardListContext) return;
        _deckMoveOpen(cardListContext.playerId);
      });
    }
    document.getElementById('deck-move-cancel').addEventListener('click', _deckMoveClose);
    if (deckMoveConfirmBtn) deckMoveConfirmBtn.addEventListener('click', _deckMoveConfirm);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && deckMoveOverlay && !deckMoveOverlay.hidden) _deckMoveClose();
    });
    if (deckMoveBody) {
      deckMoveBody.addEventListener('click', (e) => {
        if (!deckMoveCtx) return;
        const opt = e.target.closest('.deck-move-opt');
        if (opt) {
          if (opt.dataset.locate) {
            deckMoveCtx.locate = opt.dataset.locate;
            _deckMoveRenderBody();
          } else if (opt.dataset.dir) {
            deckMoveCtx.dir = opt.dataset.dir;
            deckMoveBody.querySelectorAll('.deck-move-dir').forEach(b => b.classList.toggle('active', b.dataset.dir === deckMoveCtx.dir));
          } else if (opt.dataset.dim) {
            const dim = opt.dataset.dim;
            const set = deckMoveCtx.sel[dim];
            if (!set) return;
            if (dim === 'kw') {
              // 关键词：全部 / 无关键词 / 具体关键词可自由组合，靠重绘同步高亮
              const cand = deckMoveCtx.cand.kw;
              const sp = opt.dataset.special;
              if (sp === 'all') {
                set.clear();
                cand.forEach(v => set.add(v));
                deckMoveCtx.kwAll = true;
              } else if (sp === 'none') {
                // 无关键词：与具体关键词可共存（切换式）；若当前是「全部」则以它重新开始
                const wasAllNone = deckMoveCtx.kwAll;
                deckMoveCtx.kwAll = false;
                if (wasAllNone) { set.clear(); set.add(DM_NO_KW); }
                else if (set.has(DM_NO_KW)) set.delete(DM_NO_KW);
                else set.add(DM_NO_KW);
              } else {
                const val = opt.dataset.val;
                const wasAll = deckMoveCtx.kwAll;
                deckMoveCtx.kwAll = false;
                if (wasAll) { set.clear(); set.add(val); }   // 从「全部」出发 → 以这张重新开始
                else if (set.has(val)) set.delete(val);
                else set.add(val);
              }
              _deckMoveRenderBody();
            } else {
              const val = opt.dataset.val;
              if (set.has(val)) set.delete(val); else set.add(val);
              opt.classList.toggle('active');
            }
          }
          _deckMoveRecalc();
          return;
        }
      });
      deckMoveBody.addEventListener('change', (e) => {
        if (!deckMoveCtx) return;
        if (e.target.id === 'deck-move-select') {
          if (deckMoveCtx.locate === 'shikigami') deckMoveCtx.ownerVal = e.target.value;
          else if (deckMoveCtx.locate === 'card') deckMoveCtx.cardNameVal = e.target.value;
          _deckMoveRecalc();
        }
      });
      deckMoveBody.addEventListener('input', (e) => {
        if (!deckMoveCtx) return;
        const n = parseInt(e.target.value, 10);
        const ok = !Number.isNaN(n) && n >= 1;
        if (e.target.id === 'deck-move-distance') deckMoveCtx.distance = ok ? n : 1;
        else if (e.target.id === 'deck-move-pos-start') deckMoveCtx.posStart = ok ? n : 1;
        else if (e.target.id === 'deck-move-pos-count') deckMoveCtx.posCount = ok ? n : 1;
        else return;
        _deckMoveRecalc();
      });
    }

    // 蓄力使用切换按钮
    const chargeToggleBtn = document.getElementById('card-list-charge-toggle');
    let chargeBtnsVisible = false;
    const MOBILE_HAND_MQ = window.matchMedia('(max-width: 768px)');
    let _mobileHandMode = '';   // 手机端互斥模式：'' / charge / renyin / discard / todeck / tooracle

    /** 按当前模式统一设置每张牌的按钮显隐（手机/电脑端同为互斥模式） */
    function _applyMobileHandMode() {
      document.querySelectorAll('.card-list-item__actions .btn-card-action, .card-list-item__actions .btn-card-move-oracle, .card-list-item__actions .btn-card-curse-add').forEach(btn => {
        if (btn.classList.contains('btn-card-use') || btn.classList.contains('btn-card-curse-add')) { btn.hidden = false; return; }
        if (_mobileHandMode === 'discard') btn.hidden = !btn.classList.contains('btn-card-discard');
        else if (_mobileHandMode === 'redraw') btn.hidden = !btn.classList.contains('btn-card-redraw');
        else if (_mobileHandMode === 'todeck') btn.hidden = !btn.classList.contains('btn-card-to-deck');
        else if (_mobileHandMode === 'tooracle') btn.hidden = !btn.classList.contains('btn-card-move-oracle');
        else if (_mobileHandMode === 'stack') btn.hidden = !(btn.dataset.stackBtn === 'true');
        else if (_mobileHandMode === 'charge') btn.hidden = !(btn.dataset.chargeBtn === 'true');
        else if (_mobileHandMode === 'renyin') btn.hidden = !(btn.dataset.renyinBtn === 'true');
        else btn.hidden = true;
      });
      document.querySelectorAll('.hand-toggle-btn').forEach(b => {
        b.classList.toggle('active', _mobileHandMode === b.dataset.handMode);
      });
    }

    /** 互斥切换（再点一次取消），手机/电脑端通用 */
    function _setHandActionMode(mode) {
      _mobileHandMode = (_mobileHandMode === mode) ? '' : mode;
      _applyMobileHandMode();
      _refreshCardListBtnTexts();
    }

    /** 按钮文字：手机端去掉 emoji 图标，电脑端保留（蓄力/连引/设置堆叠已在互斥开关排里，不动文字） */
    function _refreshCardListBtnTexts() {
      const isMobile = MOBILE_HAND_MQ.matches;
      const initBtn = document.getElementById('card-list-initial-hand-btn');
      if (initBtn) initBtn.textContent = isMobile ? '初始手牌' : '🎴 初始手牌';
      const bcr = document.getElementById('btn-curse-random');
      if (bcr) bcr.textContent = isMobile ? '随机结附灵咒' : '🎲 随机结附灵咒';
      const bcm = document.getElementById('btn-curse-more');
      if (bcm) bcm.textContent = isMobile ? '⚙️ 更多' : '⚙️ 更多方式';
      const bct = document.getElementById('btn-curse-toggle');
      if (bct) bct.textContent = (typeof curseRandomRepeat !== 'undefined' && curseRandomRepeat) ? (isMobile ? '全随机' : '🔁 全随机') : (isMobile ? '优先不重复' : '🔄 优先不重复');
    }

    // 互斥开关：调度 / 弃置 / 置入牌库 / 置入启悟区（手机/电脑端通用）
    document.querySelectorAll('.hand-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.handMode === 'tooracle') {
          const pid = cardListContext ? cardListContext.playerId : (localPlayerId || '1');
          if (!(typeof oracleActive !== 'undefined' && oracleActive[pid])) {
            if (typeof addSystemChatMessage === 'function') addSystemChatMessage('【系统】启悟机制未激活，无法置入启悟区');
            return;
          }
        }
        _setHandActionMode(btn.dataset.handMode);
      });
    });

    window.resetChargeToggle = function() {
      chargeBtnsVisible = false;
      _mobileHandMode = '';
      _refreshCardListBtnTexts();
      _applyMobileHandMode();
    };
    window.reapplyChargeToggle = function() {
      _applyMobileHandMode();
    };
    if (chargeToggleBtn) {
      // 样式与其它互斥开关统一（css/chat.css .hand-toggle-btn）；点击由上面的通用监听处理
    }

    // 连引使用切换按钮
    const renyinToggleBtn = document.getElementById('card-list-renyin-toggle');
    let renyinBtnsVisible = false;

    // 随机结附灵咒
    let curseRandomRepeat = false; // 手牌模式用开关：false=优先不重复, true=全随机（牌库模式固定优先不重复，按钮已按需求删除）
    document.getElementById('btn-curse-toggle').addEventListener('click', function() {
      curseRandomRepeat = !curseRandomRepeat;
      _refreshCardListBtnTexts();
    });

    document.getElementById('btn-curse-random').addEventListener('click', () => {
      if (!cardListContext) return;
      const name = document.getElementById('curse-random-input').value.trim();
      if (!name) return;
      const { playerId, type } = cardListContext;
      // 牌库模式固定“优先不重复”；手牌模式沿用原开关
      const repeatAll = (type === 'hand') ? curseRandomRepeat : false;
      _applyCurseAction({ playerId, type, curseName: name, mode: 'random', count: 1, layers: 1, repeatAll });
    });

    // ══════════════ 灵咒批量 / 指定结附（牌库「⚙️ 更多方式」） ══════════════

    /** 判断一张牌是否属于某式神（与牌表分组逻辑一致；协战牌按任一所属式神匹配；__neutral__ = 中立/无所属） */
    function _cardBelongsToOwner(card, ownerName) {
      if (!card || !ownerName) return false;
      let db = null;
      try { db = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(card.name) : null; } catch (e) { db = null; }
      const owner = String(card.owner || (db && db.owner) || '');
      if (ownerName === '__neutral__') return !owner || owner === '中立';
      if (db && db.type === 'bond' && Array.isArray(db.bondOwners) && db.bondOwners.indexOf(ownerName) !== -1) return true;
      return owner === ownerName;
    }

    /** 批量结附/移除的系统消息（按方式生成；不暴露具体是哪张牌；removeLayers=每张扣层数，null=全部移除） */
    function _curseSysMsg(opts, name, n, layers, loc, removeLayers) {
      const who = getPlayerName(opts.playerId);
      const mode = opts.mode;
      const cnt = Math.max(1, Math.min(99, parseInt(opts.count, 10) || 1));
      const arg = String(opts.arg || '').trim();
      const argDisp = (arg === '__neutral__') ? '中立/无所属' : arg;
      const rmSuffix = (removeLayers != null) ? ('（各 ' + removeLayers + ' 层）') : '';
      switch (mode) {
        case 'random':
          if (opts.repeatAll && cnt > 1) return '【系统】' + who + '为' + loc + '随机结附了灵咒「' + name + '」（重复 ' + cnt + ' 次，可能叠加同一张）';
          if (n === 1 && layers === 1) return '【系统】' + who + '为' + loc + '一张牌随机结附了灵咒「' + name + '」×1';
          return '【系统】' + who + '为' + loc + n + ' 张牌结附了灵咒「' + name + '」';
        case 'top': return '【系统】' + who + '为' + loc + '顶部的 ' + n + ' 张牌结附了灵咒「' + name + '」';
        case 'bottom': return '【系统】' + who + '为' + loc + '底部的 ' + n + ' 张牌结附了灵咒「' + name + '」';
        case 'index': return '【系统】' + who + '为' + loc + '一张牌结附了灵咒「' + name + '」×' + layers;
        case 'byName': return '【系统】' + who + '为' + loc + '所有「' + arg + '」（共 ' + n + ' 张）结附了灵咒「' + name + '」';
        case 'byOwner': return '【系统】' + who + '为「' + argDisp + '」的 ' + n + ' 张牌结附了灵咒「' + name + '」';
        case 'all': return '【系统】' + who + '为' + loc + '全部 ' + n + ' 张牌结附了灵咒「' + name + '」';
        case 'randomRemove': return '【系统】' + who + '移除了' + loc + n + ' 张牌的灵咒「' + name + '」' + rmSuffix;
        case 'byNameRemove': return '【系统】' + who + '移除了' + loc + '所有「' + arg + '」（共 ' + n + ' 张）的灵咒「' + name + '」' + rmSuffix;
        case 'byOwnerRemove': return '【系统】' + who + '移除了「' + argDisp + '」的 ' + n + ' 张牌的灵咒「' + name + '」' + rmSuffix;
        case 'allRemove': return '【系统】' + who + '移除了' + loc + '所有结附「' + name + '」的 ' + n + ' 张牌' + rmSuffix;
        default: return '';
      }
    }

    /**
     * 批量结附/移除统一入口
     * opts: { playerId, type:'deck'|'hand', curseName, mode, count, layers, repeatAll, arg, dryRun }
     * mode: random|byName|byOwner|top|bottom|index|all|randomRemove|byNameRemove|byOwnerRemove|allRemove
     * 返回 { ok, affected, done, error }
     */
    function _applyCurseAction(opts) {
      const curseName = String(opts.curseName || '').trim();
      if (!curseName) return { error: '请输入灵咒名' };
      const type = opts.type || 'deck';
      const mode = opts.mode;
      const state = getPlayerCardState(opts.playerId);
      const rawList = type === 'hand' ? state.hand : state.deck;
      const cards = (rawList || []).filter(c => c && typeof c === 'object');
      if (!cards.length) return { error: type === 'hand' ? '手牌为空' : '牌库为空' };
      const loc = type === 'hand' ? '手牌中的' : '牌库中的';
      const locShort = type === 'hand' ? '手牌中' : '牌库中';
      const count = Math.max(1, Math.min(99, parseInt(opts.count, 10) || 1));
      const layers = Math.max(1, Math.min(99, parseInt(opts.layers, 10) || 1));
      const isRemove = mode === 'randomRemove' || mode === 'byNameRemove' || mode === 'byOwnerRemove' || mode === 'allRemove';
      const hasCurse = (c) => (c.curses || []).some(x => x && x.name === curseName);

      // ── 选目标（pickMap：牌 → 命中次数，全随机可能同张多次）──
      const pickMap = new Map();
      const addPick = (c, n) => { if (c) pickMap.set(c, (pickMap.get(c) || 0) + (n || 1)); };
      if (mode === 'random') {
        if (opts.repeatAll) {
          for (let i = 0; i < count; i++) addPick(cards[Math.floor(Math.random() * cards.length)]);
        } else {
          const picks = [];
          const pool = cards.filter(c => !hasCurse(c)).slice();
          while (picks.length < count && pool.length) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
          const pool2 = cards.filter(c => hasCurse(c)).slice();   // 未结附的不够时，从已结附的里补足
          while (picks.length < count && pool2.length) picks.push(pool2.splice(Math.floor(Math.random() * pool2.length), 1)[0]);
          picks.forEach(c => addPick(c));
        }
      } else if (mode === 'top') {
        cards.slice(0, count).forEach(c => addPick(c));
      } else if (mode === 'bottom') {
        cards.slice(Math.max(0, cards.length - count)).forEach(c => addPick(c));
      } else if (mode === 'index') {
        if (count > cards.length) return { error: '第 ' + count + ' 张超出牌库张数（共 ' + cards.length + ' 张）' };
        addPick(cards[count - 1]);
      } else if (mode === 'byName' || mode === 'byNameRemove') {
        const arg = String(opts.arg || '').trim();
        if (!arg) return { error: '请输入牌名' };
        const hit = cards.filter(c => String(c.name || '').trim() === arg);
        if (!hit.length) return { error: locShort + '没有名为「' + arg + '」的牌' };
        hit.forEach(c => addPick(c));
      } else if (mode === 'byOwner' || mode === 'byOwnerRemove') {
        const arg = String(opts.arg || '').trim();
        if (!arg) return { error: '请输入式神名' };
        const hit = cards.filter(c => _cardBelongsToOwner(c, arg));
        if (!hit.length) return { error: locShort + '没有「' + arg + '」的牌' };
        hit.forEach(c => addPick(c));
      } else if (mode === 'all') {
        cards.forEach(c => addPick(c));
      } else if (mode === 'randomRemove') {
        const withCurse = cards.filter(c => hasCurse(c));
        if (!withCurse.length) return { error: locShort + '没有结附「' + curseName + '」的牌' };
        const pool = withCurse.slice();
        const picks = [];
        while (picks.length < count && pool.length) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
        picks.forEach(c => addPick(c));
      } else if (mode === 'allRemove') {
        const withCurse = cards.filter(c => hasCurse(c));
        if (!withCurse.length) return { error: locShort + '没有结附「' + curseName + '」的牌' };
        withCurse.forEach(c => addPick(c));
      } else {
        return { error: '未知方式' };
      }

      let targets = [...pickMap.entries()];
      if (isRemove) targets = targets.filter(([c]) => hasCurse(c));
      if (!targets.length) return { error: locShort + '没有可操作的目标' };
      if (opts.dryRun) return { ok: true, affected: targets.length };

      // ── 应用 ──
      // 移除层数：空 = 全部移除；数字 = 每张扣 N 层（扣到 ≤0 整条移除）
      let removeLayers = null;
      if (isRemove) {
        const raw = String(opts.layers == null ? '' : opts.layers).trim();
        const v = parseInt(raw, 10);
        removeLayers = (raw === '' || isNaN(v) || v < 1) ? null : Math.min(99, v);
      }
      targets.forEach(([c, times]) => {
        if (!c.curses) c.curses = [];
        if (isRemove) {
          const entry = c.curses.find(x => x && x.name === curseName);
          if (!entry) return;
          if (removeLayers == null) {
            c.curses = c.curses.filter(x => !(x && x.name === curseName));
          } else {
            entry.layers -= removeLayers;
            if (entry.layers <= 0) c.curses = c.curses.filter(x => !(x && x.name === curseName));
          }
        } else {
          const ex = c.curses.find(x => x && x.name === curseName);
          if (ex) ex.layers += layers * times;
          else c.curses.push({ name: curseName, layers: layers * times });
        }
      });
      const affected = targets.length;

      // ── 刷新 + 同步（一次）+ 系统消息 ──
      refreshOpenListDialog(opts.playerId);
      if (typeof syncDeckStateForce === 'function') syncDeckStateForce(opts.playerId);
      else if (typeof syncDeckState === 'function') syncDeckState(opts.playerId);
      const sysMsg = _curseSysMsg(opts, curseName, affected, layers, loc, removeLayers);
      if (sysMsg && typeof broadcastSystemMsg === 'function') broadcastSystemMsg(sysMsg);
      const done = isRemove
        ? ('已移除 ' + affected + ' 张牌的灵咒「' + curseName + '」' + (removeLayers != null ? ('（各 ' + removeLayers + ' 层）') : ''))
        : ('已为 ' + affected + ' 张牌结附灵咒「' + curseName + '」×' + layers);
      return { ok: true, affected, done };
    }

    // ── 「⚙️ 更多方式」批量结附面板（仅牌库模式）──
    let curseBatchOverlay = null;

    function _buildCurseBatchPanel() {
      const ov = document.createElement('div');
      ov.id = 'curse-batch-overlay';
      ov.hidden = true;
      ov.innerHTML = `
        <div class="curse-batch-panel">
          <h3>⛓️ 结附 / 移除灵咒</h3>
          <div class="cb-row cb-name-row"><span class="cb-label">灵咒名</span><input id="cb-name" type="text" maxlength="12" placeholder="灵咒名"></div>
          <div class="cb-row"><span class="cb-label">方式</span><select id="cb-mode">
            <optgroup label="── 结附 ──">
              <option value="random">🎲 随机 N 张</option>
              <option value="byName">📛 同名牌结附</option>
              <option value="byOwner">🎎 按所属式神</option>
              <option value="top">⬆️ 顶部 N 张</option>
              <option value="bottom">⬇️ 底部 N 张</option>
              <option value="index">🔢 指定第 N 张</option>
              <option value="all">🗂 全部牌</option>
            </optgroup>
            <optgroup label="── 移除 ──">
              <option value="randomRemove">🧹 随机移除 N 张</option>
              <option value="byNameRemove">🧹 所有同名牌移除</option>
              <option value="byOwnerRemove">🧹 按所属式神移除</option>
              <option value="allRemove">🧹 同名灵咒移除</option>
            </optgroup>
          </select></div>
          <div class="cb-row cb-curse-row" hidden><span class="cb-label">灵咒</span><select id="cb-curse-select"></select></div>
          <div class="cb-row cb-owner-row" hidden><span class="cb-label">式神</span><select id="cb-owner-select"></select></div>
          <div class="cb-row cb-strategy-row"><span class="cb-label">随机策略</span><select id="cb-strategy">
            <option value="noRepeat">优先不重复（默认）</option>
            <option value="repeat">全随机（可叠同张）</option>
          </select></div>
          <div class="cb-row cb-arg-row" hidden><span class="cb-label">牌名</span><input id="cb-arg" type="text" maxlength="40" placeholder="牌名"></div>
          <div class="cb-row cb-count-row"><span class="cb-label" id="cb-count-label">数量 N</span><input id="cb-count" type="number" min="1" max="99" value="1"></div>
          <div class="cb-row cb-layers-row"><span class="cb-label" id="cb-layers-label">每张层数</span><input id="cb-layers" type="number" min="1" max="99" placeholder="默认 1"></div>
          <div class="cb-msg" id="cb-msg" hidden></div>
          <div class="cb-actions">
            <button type="button" class="cb-exec" id="cb-exec">⛓️ 执行</button>
            <button type="button" class="cb-cancel" id="cb-cancel">取消</button>
          </div>
        </div>`;
      document.body.appendChild(ov);
      ov.querySelector('#cb-mode').addEventListener('change', () => _cbSyncFields());
      ov.querySelector('#cb-cancel').addEventListener('click', () => _closeCurseBatchPanel());
      ov.querySelector('#cb-exec').addEventListener('click', () => _cbExec());
      // 面板只能通过「取消」按钮关闭（点击遮罩空白处不关闭）
      return ov;
    }

    function _openCurseBatchPanel() {
      if (!cardListContext || cardListContext.type !== 'deck') return;
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (!curseBatchOverlay) curseBatchOverlay = _buildCurseBatchPanel();
      // 带入工具栏已输入的灵咒名
      const barName = document.getElementById('curse-random-input');
      const nameIn = curseBatchOverlay.querySelector('#cb-name');
      if (nameIn && barName && barName.value.trim() && !nameIn.value.trim()) nameIn.value = barName.value.trim();
      _cbMsg('');
      _cbSyncFields();
      curseBatchOverlay.hidden = false;
      if (nameIn) nameIn.focus();
    }

    function _closeCurseBatchPanel() {
      if (curseBatchOverlay) curseBatchOverlay.hidden = true;
    }

    /** 收集某玩家场上的式神名（读卡槽名字输入框；不含空槽） */
    function _collectFieldShikigami(playerId) {
      const out = [];
      try {
        document.querySelectorAll('.player-zone[data-player="' + playerId + '"] .card-slot').forEach(slot => {
          const el = slot.querySelector('.card-name');
          const v = el && el.value ? el.value.trim() : '';
          if (v && out.indexOf(v) === -1) out.push(v);
        });
      } catch (e) { /* 静默 */ }
      return out;
    }

    /** 收集某玩家牌库中已有的灵咒（灵咒名 → 结附张数） */
    function _collectDeckCurses(playerId) {
      const map = new Map();
      try {
        const state = getPlayerCardState(playerId);
        (state.deck || []).forEach(c => {
          if (!c || typeof c !== 'object') return;
          (c.curses || []).forEach(x => {
            if (!x || !x.name) return;
            map.set(x.name, (map.get(x.name) || 0) + 1);
          });
        });
      } catch (e) { /* 静默 */ }
      return map;
    }

    function _cbFillOwnerOptions() {
      const sel = curseBatchOverlay.querySelector('#cb-owner-select');
      if (!sel || !cardListContext) return;
      const prev = sel.value;
      const names = _collectFieldShikigami(cardListContext.playerId);
      let html = '';
      names.forEach(n => { html += '<option value="' + escapeHTML(n) + '">' + escapeHTML(n) + '</option>'; });
      html += '<option value="__neutral__">中立 / 无所属</option>';
      sel.innerHTML = html;
      if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
    }

    function _cbFillCurseOptions() {
      const sel = curseBatchOverlay.querySelector('#cb-curse-select');
      if (!sel || !cardListContext) return;
      const prev = sel.value;
      const map = _collectDeckCurses(cardListContext.playerId);
      if (!map.size) {
        sel.innerHTML = '<option value="">（牌库中还没有灵咒）</option>';
        return;
      }
      let html = '';
      map.forEach((count, name) => {
        html += '<option value="' + escapeHTML(name) + '">' + escapeHTML(name) + '（' + count + ' 张）</option>';
      });
      sel.innerHTML = html;
      if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
    }

    function _cbSyncFields() {
      if (!curseBatchOverlay) return;
      const mode = curseBatchOverlay.querySelector('#cb-mode').value;
      const isRemove = /Remove$/.test(mode);
      const isRandom = (mode === 'random');
      const isByCurse = (mode === 'allRemove');                              // 同名灵咒移除：灵咒从下拉选
      const isByOwner = (mode === 'byOwner' || mode === 'byOwnerRemove');   // 按所属式神：式神从下拉选
      const needsCount = ['random', 'top', 'bottom', 'index', 'randomRemove'].indexOf(mode) !== -1;
      const needsName = (mode === 'byName' || mode === 'byNameRemove');     // 牌名输入
      curseBatchOverlay.querySelector('.cb-name-row').hidden = isByCurse;
      curseBatchOverlay.querySelector('.cb-curse-row').hidden = !isByCurse;
      curseBatchOverlay.querySelector('.cb-owner-row').hidden = !isByOwner;
      curseBatchOverlay.querySelector('.cb-strategy-row').hidden = !isRandom;
      curseBatchOverlay.querySelector('.cb-arg-row').hidden = !needsName;
      curseBatchOverlay.querySelector('.cb-count-row').hidden = !needsCount;
      // 层数行：结附类 = 每张层数（留空=1）；移除类 = 移除层数（留空=全部移除）
      const layersLabel = curseBatchOverlay.querySelector('#cb-layers-label');
      const layersInput = curseBatchOverlay.querySelector('#cb-layers');
      layersLabel.textContent = isRemove ? '移除层数' : '每张层数';
      layersInput.placeholder = isRemove ? '留空=全部' : '默认 1';
      layersInput.value = '';   // 切换方式/打开面板时重置
      curseBatchOverlay.querySelector('#cb-count-label').textContent = (mode === 'index') ? '第 N 张' : '数量 N';
      if (isByCurse) _cbFillCurseOptions();
      if (isByOwner) _cbFillOwnerOptions();
    }

    function _cbMsg(text, isErr) {
      if (!curseBatchOverlay) return;
      const m = curseBatchOverlay.querySelector('#cb-msg');
      m.textContent = text || '';
      m.hidden = !text;
      m.classList.toggle('is-err', !!isErr);
    }

    function _cbExec() {
      if (!cardListContext || cardListContext.type !== 'deck' || !curseBatchOverlay) return;
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      const mode = curseBatchOverlay.querySelector('#cb-mode').value;
      // 灵咒名来源：同名灵咒移除 → 下拉选；其余 → 输入框
      const curseName = (mode === 'allRemove')
        ? String(curseBatchOverlay.querySelector('#cb-curse-select').value || '').trim()
        : curseBatchOverlay.querySelector('#cb-name').value.trim();
      // 归属来源：按所属式神（结附/移除）→ 下拉选（可能为 __neutral__）；其余 → 输入框
      const arg = (mode === 'byOwner' || mode === 'byOwnerRemove')
        ? curseBatchOverlay.querySelector('#cb-owner-select').value
        : curseBatchOverlay.querySelector('#cb-arg').value;
      const opts = {
        playerId: cardListContext.playerId,
        type: 'deck',
        curseName,
        mode,
        repeatAll: curseBatchOverlay.querySelector('#cb-strategy').value === 'repeat',
        arg,
        count: curseBatchOverlay.querySelector('#cb-count').value,
        layers: curseBatchOverlay.querySelector('#cb-layers').value,
      };
      if (!opts.curseName) { _cbMsg(mode === 'allRemove' ? '❌ 请选择要移除的灵咒' : '❌ 请输入灵咒名', true); return; }
      // 危险操作：先数一下将影响的张数，确认后再执行
      const needConfirm = ['all', 'byName', 'byOwner', 'allRemove', 'byNameRemove', 'byOwnerRemove'].indexOf(opts.mode) !== -1;
      if (needConfirm) {
        const dry = _applyCurseAction(Object.assign({}, opts, { dryRun: true }));
        if (dry.error) { _cbMsg('❌ ' + dry.error, true); return; }
        if (!confirm('将影响 ' + dry.affected + ' 张牌，确定执行吗？')) return;
      }
      const res = _applyCurseAction(opts);
      if (res.error) { _cbMsg('❌ ' + res.error, true); return; }
      _cbMsg('✅ ' + res.done);
    }

    document.getElementById('btn-curse-more').addEventListener('click', () => { _openCurseBatchPanel(); });

    // ================================================================
    //  牌表侧窗：按所属式神分组展示牌库内容
    // ================================================================
    /** 牌表模式开关：'' | 'draw' | 'use' | 'discard'（互斥，再点一次取消） */
    let breakdownMode = '';

    /** 同步牌表开关的选中样式 */
    function _syncBreakdownToggles() {
      if (!deckBreakdownToggles) return;
      deckBreakdownToggles.querySelectorAll('.breakdown-toggle-btn').forEach(b => {
        b.classList.toggle('active', (b.dataset.bdMode || '') === breakdownMode);
      });
    }

    /** 牌表每行的操作按钮：按当前开关（抽取 / 使用 / 弃置）生成 */
    function _breakdownRowBtn(mode, playerId, name) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'breakdown-card-row__action';
      if (mode === 'draw') {
        btn.textContent = '抽取';
        btn.title = '把「' + name + '」抽到手牌（同名牌随机一张）';
        btn.addEventListener('click', (e) => { e.stopPropagation(); drawFromDeckByName(playerId, name); });
      } else if (mode === 'use') {
        btn.classList.add('breakdown-card-row__action--use');
        btn.textContent = '使用';
        btn.title = '直接使用「' + name + '」（同名牌随机一张，等同手牌使用）';
        btn.addEventListener('click', (e) => { e.stopPropagation(); useFromDeckByName(playerId, name); });
      } else if (mode === 'discard') {
        btn.classList.add('breakdown-card-row__action--discard');
        btn.textContent = '弃置';
        btn.title = '把「' + name + '」从牌库弃置到坟场（同名牌随机一张）';
        btn.addEventListener('click', (e) => { e.stopPropagation(); discardFromDeckByName(playerId, name); });
      } else {
        return null;
      }
      return btn;
    }

    function renderDeckBreakdown(playerId) {
      _syncBreakdownToggles();
      const state = getPlayerCardState(playerId);
      const deck = (state.deck || []).filter(c => c && typeof c === 'object');
      const viewerId = getViewerPlayerId();
      const revealedSet = playerRevealedCards[viewerId] || new Set();
      deckBreakdownBody.innerHTML = '';

      if (!deck.length) {
        deckBreakdownBody.innerHTML = '<div class="breakdown-empty">牌库为空</div>';
        return;
      }

      deckBreakdownTitle.textContent = `📋 牌表（${deck.length}张）`;

      // 按所属式神分组：{ owner: { cards: [{name, count, cardRef}] } }
      const ownerMap = new Map();
      deck.forEach(card => {
        const db = CardDB.lookupExact(card.name);
        let owner;
        if (db && db.type === 'bond') {
          // 协战牌：固定归到「A×B」一组（不受导入区段头影响）
          const bo = Array.isArray(db.bondOwners) ? db.bondOwners.filter(Boolean) : [];
          owner = bo.length ? bo.join('×') : ((db.owner) || card.owner || '无归属');
        } else {
          owner = String(card.owner || (db && db.owner) || '无归属');
        }
        if (!ownerMap.has(owner)) ownerMap.set(owner, new Map());
        const nameMap = ownerMap.get(owner);
        const existing = nameMap.get(card.name);
        if (existing) {
          existing.count += 1;
          existing.cards.push(card);
        } else {
          nameMap.set(card.name, { count: 1, cards: [card], name: card.name });
        }
      });

      // 排序：按式神名
      const sortedOwners = [...ownerMap.keys()].sort((a, b) => a.localeCompare(b, 'zh'));

      sortedOwners.forEach(owner => {
        const group = document.createElement('div');
        group.className = 'breakdown-owner-group';

        const header = document.createElement('div');
        header.className = 'breakdown-owner-group__header';
        const totalInGroup = [...ownerMap.get(owner).values()].reduce((s, e) => s + e.count, 0);
        header.textContent = `▼ ${owner}（${totalInGroup}）`;
        group.appendChild(header);

        const nameMap = ownerMap.get(owner);
        const sortedNames = [...nameMap.keys()].sort((a, b) => a.localeCompare(b, 'zh'));

        sortedNames.forEach(name => {
          const entry = nameMap.get(name);
          const sampleCard = entry.cards[0];
          const isRevealed = revealedSet.has(sampleCard.id);
          const row = document.createElement('div');
          row.className = 'breakdown-card-row';

          const nameSpan = document.createElement('span');
          nameSpan.className = 'breakdown-card-row__name';
          // 自己的牌表全部可见；对手的牌表仅揭示牌可见
          const showName = isViewingOwnCards(playerId) || isRevealed;
          nameSpan.textContent = showName ? _displayCardName(name) : '未知';
          if (!showName) {
            nameSpan.style.color = 'var(--text-muted, #888)';
            nameSpan.style.cursor = 'default';
          }
          // 食材牌/佳肴：存储数据供浮窗显示
          if (showName && sampleCard._food) {
            nameSpan.dataset.food = JSON.stringify(sampleCard);
          }
          row.appendChild(nameSpan);

          // 数量
          if (entry.count > 1) {
            const countSpan = document.createElement('span');
            countSpan.className = 'breakdown-card-row__count';
            countSpan.textContent = '×' + entry.count;
            row.appendChild(countSpan);
          }

          // 堆叠：自己的牌表看得见牌名 → 显示本局生效上限（点一下开堆叠管理窗）
          const bdOwn = isViewingOwnCards(playerId);
          const bdSpec = (typeof isSpectator !== 'undefined' && isSpectator);
          if (showName && typeof window.StackManage === 'object'
              && window.StackManage.limitOf(playerId, sampleCard, bdOwn && !bdSpec) > 0) {
            const limSpan = document.createElement('span');
            limSpan.className = 'breakdown-card-row__stack';
            limSpan.textContent = '堆叠上限 ' + window.StackManage.limitOf(playerId, sampleCard, bdOwn && !bdSpec);
            limSpan.title = '点击打开堆叠管理（改本叠 / 本局上限）';
            limSpan.addEventListener('click', (e) => {
              e.stopPropagation();
              window.StackManage.open(playerId, sampleCard, { canEdit: bdOwn && !bdSpec });
            });
            row.appendChild(limSpan);
          }

          // 灵咒：仅已揭示的牌显示（牌库里的牌不展示哪张结了灵咒）
          if (isRevealed && sampleCard.curses && sampleCard.curses.length) {
            const cursesSpan = document.createElement('span');
            cursesSpan.className = 'breakdown-card-row__curses';
            sampleCard.curses.forEach(c => {
              const tag = document.createElement('span');
              tag.className = 'breakdown-card-row__curse-tag';
              tag.textContent = '⛓️' + c.name + curseQtyText(c.layers);
              cursesSpan.appendChild(tag);
            });
            row.appendChild(cursesSpan);
          }

          // 操作按钮：只在「自己的牌表」+ 上方开关选中时出现（互斥，和手牌那套一致）
          if (showName && bdOwn && !bdSpec && breakdownMode) {
            const actBtn = _breakdownRowBtn(breakdownMode, playerId, name);
            if (actBtn) row.appendChild(actBtn);
          }

          group.appendChild(row);
        });

        deckBreakdownBody.appendChild(group);
      });
    }

    function refreshDeckBreakdown(playerId) {
      if (deckBreakdownPanel.hidden) return;
      if (!cardListContext || cardListContext.playerId !== playerId) return;
      if (cardListContext.type !== 'deck') return;
      renderDeckBreakdown(playerId);
    }

    // 牌表按钮：切换侧窗（手机端 = 盖在牌库弹窗之上的独立弹窗）
    cardListBreakdownBtn.addEventListener('click', () => {
      if (!cardListContext || cardListContext.type !== 'deck') return;
      const wasHidden = deckBreakdownPanel.hidden;
      deckBreakdownPanel.hidden = !wasHidden;
      if (!wasHidden) {
        _closeBreakdown();
      } else {
        _openBreakdown(cardListContext.playerId);
      }
      cardListBreakdownBtn.textContent = deckBreakdownPanel.hidden ? '📋 查看牌表' : '📋 隐藏牌表';
    });

    deckBreakdownClose.addEventListener('click', _closeBreakdown);

    /** 手机端判断（与 CSS 的 max-width: 768px 一致） */
    function _bdIsMobile() {
      return window.matchMedia('(max-width: 768px)').matches;
    }

    /** 重置牌表：关闭 / 切换弹窗时用（含手机端独立弹窗状态与开关选中态） */
    function _resetBreakdownPanel() {
      deckBreakdownPanel.hidden = true;
      deckBreakdownBody.innerHTML = '';
      deckBreakdownPanel.classList.remove('mobile-dialog');
      deckBreakdownPanel.style.transform = '';
      deckBreakdownPanel.style.transition = '';
      cardListOverlay.classList.remove('bd-open');
      breakdownMode = '';
      _syncBreakdownToggles();
    }

    /** 打开牌表：手机端收起牌库弹窗，牌表变成盖在上面的独立弹窗（不再挤成半宽） */
    function _openBreakdown(playerId) {
      if (_bdIsMobile()) {
        deckBreakdownPanel.classList.add('mobile-dialog');
        deckBreakdownPanel.style.transform = '';
        deckBreakdownPanel.style.transition = '';
        // 只藏牌库弹窗本体（牌表是它的子节点，整个遮罩藏了会连牌表一起消失）
        cardListOverlay.classList.add('bd-open');
      } else if (cardListDragOffset.x !== 0 || cardListDragOffset.y !== 0) {
        // 桌面端：跟着牌库弹窗的拖拽偏移，出现在它旁边
        deckBreakdownPanel.style.transform = `translate(${cardListDragOffset.x}px, ${cardListDragOffset.y}px)`;
        deckBreakdownPanel.style.transition = 'none';
      }
      renderDeckBreakdown(playerId);
    }

    /** 关闭牌表：手机端把牌库弹窗放回来 */
    function _closeBreakdown() {
      _resetBreakdownPanel();
      cardListBreakdownBtn.textContent = '📋 查看牌表';
    }

    // 牌表模式开关：抽取 / 使用 / 弃置（互斥，再点一次取消）
    deckBreakdownToggles.addEventListener('click', (e) => {
      const btn = e.target.closest ? e.target.closest('.breakdown-toggle-btn') : null;
      if (!btn) return;
      const mode = btn.dataset.bdMode || '';
      breakdownMode = (breakdownMode === mode) ? '' : mode;
      _syncBreakdownToggles();
      if (cardListContext && cardListContext.type === 'deck') renderDeckBreakdown(cardListContext.playerId);
    });

    // 删除牌库所有卡牌（二次确认；不进坟场）
    deckBreakdownClearBtn.addEventListener('click', () => {
      if (!cardListContext || cardListContext.type !== 'deck') return;
      const pid = cardListContext.playerId;
      const n = (getPlayerCardState(pid).deck || []).length;
      if (!n) { broadcastSystemMsg('【系统】牌库已经是空的'); return; }
      if (!window.confirm(`确定删除牌库里的全部 ${n} 张牌吗？\n（不会进坟场，删掉后可以重新导入卡组）`)) return;
      clearDeck(pid);
    });

    // ================================================================
    //  烹饪系统 (Cooking)
    // ================================================================
    const FOOD_TYPES = ['山珍', '海味', '时蔬'];
    const FOOD_LEVEL_SUFFIX = { 1: '良', 2: '优', 3: '极' };
    const FOOD_EFFECTS = {
      '山珍': { 1: '+1力量', 2: '+2力量', 3: '+3力量' },
      '海味': { 1: '+1生命', 2: '+2生命', 3: '+3生命' },
      '时蔬': { 1: ['昂扬'], 2: ['昂扬', '贯通'], 3: ['昂扬', '贯通', '迅捷'] },
    };
    const FOOD_TYPE_ICONS = { '山珍': '🍄', '海味': '🐟', '时蔬': '🥬', '佳肴': '🍲' };

    /** 判断是否为食材牌（不含佳肴） */
    function isFoodCard(card) {
      return card && card._food && card._foodType !== '佳肴';
    }

    /** 判断是否为佳肴 */
    function isFeastCard(card) {
      return card && card._food && card._foodType === '佳肴';
    }

    /** 判断任意食物牌（食材或佳肴） */
    function isAnyFoodCard(card) {
      return card && card._food;
    }

    /** 生成食物卡备注（隐藏数据，随系统消息传递，不展示；供悬浮窗实时生成真实效果） */
    window.getFoodNote = function(card) {
      if (!isAnyFoodCard(card)) return null;
      return {
        name: card.name,
        _food: true,
        _foodType: card._foodType,
        _foodLevel: card._foodLevel,
        _foodEffects: card._foodEffects || [],
        _foodIngredients: card._foodIngredients || '',
      };
    };

    /** 根据式神等级生成一张随机食材牌 */
    function generateFoodCard(level) {
      const lv = (level >= 1 && level <= 3) ? level : 1;
      const type = FOOD_TYPES[Math.floor(Math.random() * FOOD_TYPES.length)];
      const suffix = FOOD_LEVEL_SUFFIX[lv] || '良';
      const name = type + '·' + suffix;
      let effectDesc;
      if (type === '时蔬') {
        const pool = FOOD_EFFECTS[type][lv] || FOOD_EFFECTS[type][1];
        effectDesc = pool[Math.floor(Math.random() * pool.length)];
      } else {
        effectDesc = FOOD_EFFECTS[type][lv] || FOOD_EFFECTS[type][1];
      }
      return {
        id: ++cardIdCounter,
        name: name,
        curses: [],
        _food: true,
        _foodType: type,
        _foodLevel: lv,
        _foodEffects: [effectDesc],
      };
    }

    /** 确定式神等级：从卡牌槽左上角 .card-level 读取 */
    function getShikigamiLevel(slot) {
      if (!slot) return 1;
      const levelInput = slot.querySelector('.card-level');
      if (levelInput) {
        const val = parseInt(levelInput.value, 10);
        if (val >= 1 && val <= 3) return val;
      }
      return 1;
    }

    /** 将3张食材牌合成为1张佳肴 */
    function synthesizeFood(playerId, cards) {
      const allEffects = [];
      cards.forEach(c => {
        if (c._foodEffects) allEffects.push(...c._foodEffects);
      });
      const nameCounts = new Map();
      cards.forEach(c => { nameCounts.set(c.name, (nameCounts.get(c.name) || 0) + 1); });
      const ingredients = [...nameCounts.entries()].map(([n, cnt]) => cnt > 1 ? `${n}×${cnt}` : n).join('、');
      return {
        id: ++cardIdCounter,
        name: '佳肴',
        curses: [],
        _food: true,
        _foodType: '佳肴',
        _foodLevel: 0,
        _foodEffects: allEffects,
        _foodIngredients: ingredients,
      };
    }

    /** 置入食材：选择式神 → 按等级置入一张食材牌（不检测三张合成佳肴） */
    function performInsertFood(slot) {
      const playerId = slot.dataset.slotPlayer;
      if (!playerId) return;
      const state = getPlayerCardState(playerId);
      if (!state) return;
      const cardName = (slot.querySelector('.card-name')?.value || '').trim();
      if (!cardName) return;
      const playerName = getPlayerName(playerId);
      const isMyOp = (typeof isMyZone === 'function') ? isMyZone(playerId) : true;

      // 置入食材专属特效动画（🥬🍖，与烹饪不同）
      if (typeof DamageEffects !== 'undefined' && DamageEffects.playInsertFoodEffect) {
        DamageEffects.playInsertFoodEffect(slot);
      }
      // 同步置入食材动画到对手/观众
      if (!isSoloMode && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'cook-effect', kind: 'insertfood', playerId: slot.dataset.slotPlayer, slotIndex: slot.dataset.slotIndex });
      }

      // 确定式神等级，按等级生成食材牌
      const level = getShikigamiLevel(slot);
      const foodCard = generateFoodCard(level);
      pushCardToHand(playerId, foodCard);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);

      if (typeof syncDeckStateForce === 'function') {
        syncDeckStateForce(playerId);
      } else {
        syncDeckState(playerId);
      }

      // 系统消息：自己看到详细，对手看到摘要
      const detailMsg = `【系统】${playerName}为「${cardName}」置入了一张食材牌「${foodCard.name}」`;
      const summaryMsg = `【系统】${playerName}为「${cardName}」置入了一张${level}级食材牌`;
      if (isMyOp) {
        addSystemChatMessage(detailMsg, window.getFoodNote ? window.getFoodNote(foodCard) : null);
        if (window.Undo && Undo.noteMessage) Undo.noteMessage('置入食材');
        if (!isSoloMode && isConnected() && typeof sendToPeer === 'function') {
          sendToPeer({ type: 'sysmsg', text: summaryMsg });
        }
      } else {
        broadcastSystemMsg(summaryMsg);
      }
    }

    /** 执行烹饪：选择式神 → 获得食材牌 → 可能的佳肴合成 */
    function performCooking(slot) {
      const playerId = slot.dataset.slotPlayer;
      if (!playerId) return;
      const state = getPlayerCardState(playerId);
      if (!state) return;
      const cardName = (slot.querySelector('.card-name')?.value || '').trim();
      if (!cardName) return;
      const playerName = getPlayerName(playerId);
      const isMyOp = (typeof isMyZone === 'function') ? isMyZone(playerId) : true;

      // 烹饪特效动画（本地）
      if (typeof DamageEffects !== 'undefined' && DamageEffects.playCookEffect) {
        DamageEffects.playCookEffect(slot);
      }
      // 同步烹饪动画到对手/观众
      if (!isSoloMode && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'cook-effect', playerId: slot.dataset.slotPlayer, slotIndex: slot.dataset.slotIndex });
      }

      // 确定式神等级（从卡牌槽左上角 .card-level 读取）
      const level = getShikigamiLevel(slot);

      // 生成食材牌
      const foodCard = generateFoodCard(level);
      pushCardToHand(playerId, foodCard);
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);

      // 联机同步：需要跨玩家强制同步
      if (typeof syncDeckStateForce === 'function') {
        syncDeckStateForce(playerId);
      } else {
        syncDeckState(playerId);
      }

      // 系统消息：自己看到详细，对手看到摘要
      const detailMsg = `【系统】${playerName}使「${cardName}」进行了一次烹饪，获得了「${foodCard.name}」`;
      const summaryMsg = `【系统】${playerName}使「${cardName}」进行了一次烹饪，获得了一张${level}级食材牌`;
      if (isMyOp) {
        // 我为自己烹饪：我看到详细，对手看到摘要
        addSystemChatMessage(detailMsg, window.getFoodNote ? window.getFoodNote(foodCard) : null);
        if (window.Undo && Undo.noteMessage) Undo.noteMessage('烹饪');
        if (!isSoloMode && isConnected() && typeof sendToPeer === 'function') {
          sendToPeer({ type: 'sysmsg', text: summaryMsg });
        }
      } else {
        // 我为对手烹饪：双方都看到摘要
        broadcastSystemMsg(summaryMsg);
      }

      // 检查手中是否有≥3张食材牌（不含佳肴），有则合成
      const foodCards = state.hand.filter(c => isFoodCard(c));
      if (foodCards.length >= 3) {
        const shuffled = [...foodCards].sort(() => Math.random() - 0.5);
        const selected = shuffled.slice(0, 3);
        // 安全移除：逐张匹配，双重验证 isFoodCard 防止误删
        selected.forEach(card => {
          const idx = state.hand.findIndex(hc => hc.id === card.id && isFoodCard(hc));
          if (idx !== -1) state.hand.splice(idx, 1);
        });
        const feast = synthesizeFood(playerId, selected);
        pushCardToHand(playerId, feast);
        updateDeckButtons(playerId);
        refreshOpenListDialog(playerId);
        if (typeof syncDeckStateForce === 'function') {
          syncDeckStateForce(playerId);
        } else {
          syncDeckState(playerId);
        }
        // 仅合成方注册佳肴到CardDB并可查看效果
        const detailFeast = `【系统】${playerName}将3张食材牌合成为「佳肴」`;
        const summaryFeast = `【系统】${playerName}将3张食材牌合成为佳肴（不可查看）`;
        if (isMyOp) {
          // 注册佳肴到CardDB，使「佳肴」可悬浮查看
          if (typeof CardDB !== 'undefined' && typeof CardDB.addCustom === 'function') {
            const ingredientText = feast._foodIngredients ? '由' + feast._foodIngredients + '合成' : '';
            const feastDef = {
              type: 'curse', name: '佳肴', owner: '中立',
              effect: ingredientText + '\n' + feast._foodEffects.join('\n'),
              _food: true, _foodType: '佳肴', _foodLevel: 0,
              _foodEffects: feast._foodEffects, _foodIngredients: feast._foodIngredients,
            };
            CardDB.addCustom(feastDef);
            // 同步佳肴定义给对方，使对方也能悬浮查看正确效果
            if (!isSoloMode && isConnected() && typeof sendToPeer === 'function') {
              sendToPeer({ type: 'food-card-register', card: feastDef });
            }
          }
          addSystemChatMessage(detailFeast, window.getFoodNote ? window.getFoodNote(feast) : null);
        if (window.Undo && Undo.noteMessage) Undo.noteMessage('合成佳肴');
          if (!isSoloMode && isConnected() && typeof sendToPeer === 'function') {
            sendToPeer({ type: 'sysmsg', text: summaryFeast });
          }
        } else {
          broadcastSystemMsg(summaryFeast);
        }
      }
    }
    const dropdownToggle = document.getElementById('btn-dropdown-toggle');
    const dropdownMenu = document.getElementById('dropdown-other-menu');

    dropdownToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      // 互斥：关闭另一个下拉
      const mechanicMenu = document.getElementById('dropdown-mechanic-menu');
      if (mechanicMenu) mechanicMenu.hidden = true;
      dropdownMenu.hidden = !dropdownMenu.hidden;
    });

    document.addEventListener('click', () => {
      dropdownMenu.hidden = true;
    });

    dropdownMenu.addEventListener('click', (e) => {
      const action = e.target.dataset.action;
      if (!action) {
        // 设置/退出按钮（手机端移入菜单，无 data-action）：点击后关闭菜单
        if (e.target.id === 'game-btn-settings' || e.target.id === 'game-btn-exit') {
          dropdownMenu.hidden = true;
        }
        return;
      }
      // 观众只能使用式神录
      if (typeof isSpectator !== 'undefined' && isSpectator && action !== 'shikigami-book') return;
      dropdownMenu.hidden = true;
      switch (action) {
        case 'save-game':
          _handleSaveGame();
          break;
        case 'load-game':
          _handleLoadGame();
          break;
        case 'shikigami-book':
          openShikigamiBook();
          break;
        case 'debug-panel':
          if (typeof DebugPanel !== 'undefined') {
            DebugPanel.toggle();
          }
          break;
      }
    });

    // ================================================================
    //  命运抉择系统
    // ================================================================
    const fateOverlay = document.getElementById('fate-dialog-overlay');
    const fateSlotTop = document.getElementById('fate-slot-top');
    const fateSlotBottom = document.getElementById('fate-slot-bottom');
    const fateBtnStart = document.getElementById('fate-btn-start');
    const fateBtnSwap = document.getElementById('fate-btn-swap');
    const fateBtnConfirm = document.getElementById('fate-dialog-confirm');
    const fateBtnCancel = document.getElementById('fate-dialog-cancel');

    let fateContext = null;

    function openFateDialog(playerId) {
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      const state = getPlayerCardState(playerId);
      if (state.deck.length < 2) {
        broadcastSystemMsg(`【系统】${getPlayerName(playerId)}牌库不足2张，无法进行命运抉择`);
        return;
      }
      const opId = (typeof localPlayerId !== 'undefined' && localPlayerId && localPlayerId !== '0') ? localPlayerId : '1';
      document.getElementById('fate-dialog-title').textContent = `🔀 命运抉择 - ${getPlayerName(playerId)}`;
      fateContext = { playerId, operatorId: opId, topCard: null, bottomCard: null, swapped: false };
      fateSlotTop.innerHTML = '<span class="fate-slot-placeholder">牌库顶</span>';
      fateSlotBottom.innerHTML = '<span class="fate-slot-placeholder">牌库底</span>';
      fateBtnStart.hidden = false;
      fateBtnSwap.hidden = true;
      fateBtnCancel.hidden = false;
      fateOverlay.hidden = false;
    }

    function closeFateDialog(cancel) {
      if (cancel && fateContext && fateContext.topCard) {
        broadcastSystemMsg(`【系统】${getPlayerName(fateContext.playerId)}取消了命运抉择..`);
      }
      fateOverlay.hidden = true;
      fateContext = null;
    }

    function startFate() {
      if (!fateContext) return;
      const { playerId } = fateContext;
      const state = getPlayerCardState(playerId);
      if (state.deck.length < 2) return;
      const topCard = state.deck[0];
      const bottomCard = state.deck[state.deck.length - 1];
      fateContext.topCard = topCard;
      fateContext.bottomCard = bottomCard;
      fateContext.swapped = false;

      // 命运抉择揭示：不管给自己还是给别人操作，都要记成「已看过」。
      // 否则自己给自己抉择之后，牌库列表里那两张还是「未知」（和占卜的表现不一致）
      const opId = fateContext.operatorId || playerId;
      if (!playerFateRevealedCards[opId]) playerFateRevealedCards[opId] = new Set();
      playerFateRevealedCards[opId].add(topCard.id);
      playerFateRevealedCards[opId].add(bottomCard.id);
      // 同步到服务器（刷新 / 重连后可恢复）
      if (typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'fate-revealed-cards', playerId: opId, cardIds: [...playerFateRevealedCards[opId]] });
      }

      _renderFateSlots(fateContext, playerId);
      fateBtnStart.hidden = true;
      fateBtnSwap.hidden = false;
      fateBtnCancel.hidden = true;

      const tgtName = getPlayerName(playerId);
      const opName = getPlayerName(opId);
      const msg = opId !== playerId
        ? `【系统】${opName}正在为${tgtName}命运抉择...`
        : `【系统】${tgtName}正在命运抉择...`;
      broadcastSystemMsg(msg);
    }

    function _renderFateSlots(ctx, playerId) {
      const own = isViewingOwnCards(playerId);
      _renderFateCardSlot(fateSlotTop, '牌库顶', ctx.topCard, own);
      _renderFateCardSlot(fateSlotBottom, '牌库底', ctx.bottomCard, own);
    }

    function _renderFateCardSlot(slotEl, title, card, own) {
      // 命运抉择揭示：操作者即使不是牌主也能看到
      const opId = fateContext ? (fateContext.operatorId || fateContext.playerId) : null;
      const viewerId = getViewerPlayerId();
      const isFateRevealed = opId && playerFateRevealedCards[viewerId] && playerFateRevealedCards[viewerId].has(card.id);
      const canSee = own || isFateRevealed;

      if (!canSee) {
        slotEl.innerHTML = `<div class="fate-card-title">${title}</div><div class="fate-card-name" style="color:#888">未知</div>`;
        return;
      }
      const db = (typeof CardDB !== 'undefined') ? CardDB.lookupExact(card.name) : null;
      const typeNames = { shikigami:'式神', summon:'召唤物', spell:'法术', battle:'战斗', form:'形态', realm:'幻境', curse:'灵咒', bond:'协战' };

      let html = `<div class="fate-card-title">${title}</div>`;

      // 等级菱形
      if (db && db.level) {
        html += `<span class="fate-mini-level"><span>${db.level}</span></span>`;
      }

      // 名称
      html += `<div class="fate-card-name">${card.name}</div>`;

      // 效果描述
      const eff = db ? (db.effect || db.ability || '') : '';
      if (eff) html += `<div class="fate-card-effect">${eff}</div>`;

      // 灵咒
      if (card.curses && card.curses.length) {
        html += '<div class="fate-card-curses">';
        card.curses.forEach(c => {
          html += `<span class="fate-curse-tag">⛓️${c.name}${curseQtyText(c.layers)}</span>`;
        });
        html += '</div>';
      }

      // 底部
      if (db) {
        const typeCN = typeNames[db.type] || db.type;
        html += `<div class="fate-card-footer">${db.owner || '中立'} - ${typeCN}</div>`;
      } else {
        html += '<div class="fate-card-footer">未录入数据</div>';
      }

      // 左右下角属性
      if (db) {
        let bl = '', br = '', blColor = '', brColor = '';
        switch (db.type) {
          case 'battle': case 'bond':
            if ((db.atkBonus || 0) > 0) { bl = '+' + db.atkBonus; blColor = '#50c8b4'; }
            else if ((db.atkBonus || 0) < 0) { bl = '' + db.atkBonus; blColor = '#ff6e6e'; }
            else if (db.atkPenalty > 0) { bl = '-' + db.atkPenalty; blColor = '#ff6e6e'; }
            if ((db.shieldBonus || 0) > 0) { br = '+' + db.shieldBonus; brColor = '#64d264'; }
            else if ((db.shieldBonus || 0) < 0) { br = '' + db.shieldBonus; brColor = '#ff6e6e'; }
            else if (db.shieldPenalty > 0) { br = '-' + db.shieldPenalty; brColor = '#ff6e6e'; }
            break;
          case 'spell':
            if (db.atkBonus > 0) { bl = '+' + db.atkBonus; blColor = '#50c8b4'; }
            if (db.hpBonus > 0) { br = '+' + db.hpBonus; brColor = '#64d264'; }
            break;
          case 'realm':
            if (db.durability > 0) { br = '' + db.durability; brColor = '#c8a0f0'; }
            break;
          case 'form':
            if (db.attack != null) { bl = '' + db.attack; blColor = '#50c8b4'; }
            if (db.hp != null) { br = '' + db.hp; brColor = '#ff8282'; }
            break;
          case 'shikigami': case 'summon':
            if (db.attack != null) { bl = '' + db.attack; blColor = '#50c8b4'; }
            if (db.hp != null) { br = '' + db.hp; brColor = '#ff8282'; }
            break;
        }
        if (bl) html += `<span class="fate-stat fate-stat--bl" style="color:${blColor};border-color:${blColor}">${bl}</span>`;
        if (br) html += `<span class="fate-stat fate-stat--br" style="color:${brColor};border-color:${brColor}">${br}</span>`;
      }

      slotEl.innerHTML = html;

      // 自适应缩字：效果超长时先小幅缩字，还放不下就交给卡内滚动
      // 初始字号取 CSS 计算值（手机端是 14px，不能硬编码 15 把它盖掉）
      if (eff) {
        const effEl = slotEl.querySelector('.fate-card-effect');
        if (effEl) {
          let s = parseFloat(getComputedStyle(effEl).fontSize) || 15;
          const minS = Math.max(11, Math.round(s * 0.8));
          requestAnimationFrame(() => {
            while (effEl.scrollHeight > effEl.clientHeight + 2 && s > minS) {
              s -= 1;
              effEl.style.fontSize = s + 'px';
            }
          });
        }
      }
    }

    function swapFateCards() {
      if (!fateContext) return;
      fateContext.swapped = !fateContext.swapped;
      const tmp = fateContext.topCard;
      fateContext.topCard = fateContext.bottomCard;
      fateContext.bottomCard = tmp;
      if (typeof gsap !== 'undefined') {
        const topEl = fateSlotTop;
        const bottomEl = fateSlotBottom;
        const topY = topEl.getBoundingClientRect().top;
        const bottomY = bottomEl.getBoundingClientRect().top;
        const delta = bottomY - topY;
        const tl = gsap.timeline();
        tl.to(topEl, { y: delta, duration: 0.35, ease: 'power2.inOut' }, 0);
        tl.to(bottomEl, { y: -delta, duration: 0.35, ease: 'power2.inOut' }, 0);
        tl.call(() => {
          _renderFateSlots(fateContext, fateContext.playerId);
          gsap.set([topEl, bottomEl], { y: 0 });
        });
      }
    }

    function confirmFate() {
      if (!fateContext) return;
      const { playerId, swapped } = fateContext;
      const state = getPlayerCardState(playerId);
      if (swapped && state.deck.length >= 2) {
        const top = state.deck.shift();
        const bottom = state.deck.pop();
        state.deck.unshift(bottom);
        state.deck.push(top);
      }
      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      if (typeof syncDeckStateForce === 'function') syncDeckStateForce(playerId); else syncDeckState(playerId);
      const opId = fateContext.operatorId || playerId;
      const isHelp = opId !== playerId;
      const tgtName = getPlayerName(playerId);
      const opName = getPlayerName(opId);
      const msg = isHelp
        ? `【系统】${opName}完成了对${tgtName}的命运抉择`
        : `【系统】${tgtName}完成了命运抉择`;
      broadcastSystemMsg(msg);
      closeFateDialog();
    }

    fateBtnStart.addEventListener('click', startFate);
    fateBtnSwap.addEventListener('click', swapFateCards);
    fateBtnConfirm.addEventListener('click', confirmFate);
    fateBtnCancel.addEventListener('click', () => closeFateDialog(true));

    // Esc 关闭命运抉择
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && fateOverlay && !fateOverlay.hidden) {
        closeFateDialog(true);
      }
    });

    // ================================================================
    //  初始手牌系统
    const initialHandOverlay = document.getElementById('initial-hand-overlay');
    const initialHandCountInput = document.getElementById('initial-hand-count-input');
    const initialHandDrawBtn = document.getElementById('initial-hand-draw-btn');
    const initialHandCardsBody = document.getElementById('initial-hand-cards-body');
    const initialHandCancelBtn = document.getElementById('initial-hand-cancel');
    const initialHandConfirmBtn = document.getElementById('initial-hand-confirm');
    const initialHandStatus = document.getElementById('initial-hand-status');

    /** 初始手牌上下文
     *  { playerId, cards: [{ id, name, curses, mulliganed }], used, swaps: [{from,to}] }
     *  · 「调度」是立即生效的：每点一次就把这张换成牌库里随机另一张
     *    整手最多 3 次（同一张牌也可以再换）
     *  · 为了「取消 = 什么都不变」，全程只动这个工作副本；
     *    牌库要等点「确定」、真正从牌库抽牌时才动
     */
    let initialHandContext = null;
    const INITIAL_HAND_MULLIGAN_MAX = 3;

    /** 打开初始手牌弹窗 */
    function openInitialHandDialog(playerId) {
      const state = getPlayerCardState(playerId);
      if (!state.deck.length) {
        broadcastSystemMsg(`【系统】${getPlayerName(playerId)}的牌库为空，无法抽取初始手牌`);
        return;
      }
      initialHandContext = {
        playerId,
        cards: [],
        used: 0,
        swaps: [],
      };
      initialHandCountInput.value = Math.min(5, state.deck.length);
      initialHandCountInput.max = state.deck.length;
      initialHandCardsBody.innerHTML = '';
      if (initialHandStatus) { initialHandStatus.hidden = true; initialHandStatus.textContent = ''; }
      initialHandOverlay.hidden = false;
      initialHandCountInput.focus();
      initialHandCountInput.select();

      // 绑定标题拖拽
      const dialogEl = initialHandOverlay.querySelector('.speak-dialog');
      let dragStart = null;
      let dragOffset = { x: 0, y: 0 };
      const titleEl = document.getElementById('initial-hand-title');
      titleEl.style.cursor = 'grab';
      titleEl.onmousedown = function(e) {
        if (e.target.closest('button')) return;
        dragStart = { x: e.clientX - dragOffset.x, y: e.clientY - dragOffset.y };
        dialogEl.style.cursor = 'grabbing';
        e.preventDefault();
      };
      document.addEventListener('mousemove', function onMove(e) {
        if (!dragStart || initialHandOverlay.hidden) return;
        dragOffset.x = e.clientX - dragStart.x;
        dragOffset.y = e.clientY - dragStart.y;
        dialogEl.style.transform = `translate(${dragOffset.x}px, ${dragOffset.y}px)`;
        dialogEl.style.transition = 'none';
      });
      document.addEventListener('mouseup', function onUp() {
        if (!dragStart) return;
        dragStart = null;
        dialogEl.style.cursor = '';
      });
    }

    /** 关闭初始手牌弹窗 */
    function closeInitialHandDialog() {
      initialHandOverlay.hidden = true;
      initialHandContext = null;
      initialHandCardsBody.innerHTML = '';
      // 重置拖拽
      const dialogEl = initialHandOverlay.querySelector('.speak-dialog');
      if (dialogEl) {
        dialogEl.style.transform = '';
        dialogEl.style.transition = '';
        dialogEl.style.cursor = '';
      }
      document.getElementById('initial-hand-title').style.cursor = '';
    }

    /** 从牌库随机抽取 count 张牌（不改变牌库，返回副本） */
    function drawInitialCards(playerId, count) {
      const state = getPlayerCardState(playerId);
      const deck = state.deck.filter(c => c && typeof c === 'object');
      if (!deck.length) return [];
      const clamped = Math.min(count, deck.length);
      // 随机抽取 clamped 张（不改变牌库顺序）
      const indices = [...Array(deck.length).keys()];
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [indices[i], indices[j]] = [indices[j], indices[i]];
      }
      const selected = indices.slice(0, clamped).map(i => ({
        id: deck[i].id,
        name: deck[i].name,
        curses: deck[i].curses ? deck[i].curses.map(c => ({ name: c.name, layers: c.layers })) : [],
      }));
      return selected;
    }

    /** 渲染初始手牌卡牌列表 */
    function renderInitialHandCards() {
      if (!initialHandContext) return;
      const c = initialHandContext;
      initialHandCardsBody.innerHTML = '';

      c.cards.forEach((card, idx) => {
        const item = document.createElement('div');
        item.className = 'initial-hand-card' + (card.mulliganed ? ' initial-hand-card--swapped' : '');
        item.dataset.displayIndex = idx;

        const indexSpan = document.createElement('span');
        indexSpan.className = 'initial-hand-card__index';
        indexSpan.textContent = '#' + (idx + 1);
        item.appendChild(indexSpan);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'initial-hand-card__name card-list-item__name';
        nameSpan.textContent = card.name || '(未命名)';
        item.appendChild(nameSpan);

        if (card.mulliganed) {
          const tag = document.createElement('span');
          tag.className = 'initial-hand-card__tag';
          tag.textContent = '已调度';
          item.appendChild(tag);
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'initial-hand-card__btn';
        btn.textContent = '调度';
        const noMore = c.used >= INITIAL_HAND_MULLIGAN_MAX;
        // 整手共用 3 次：同一张牌换过之后还能再换（只要次数没用完）
        btn.disabled = noMore;
        btn.title = noMore ? `最多只能调度 ${INITIAL_HAND_MULLIGAN_MAX} 次，已用完`
          : (card.mulliganed ? `这张已经换过了，还能再换（剩余 ${INITIAL_HAND_MULLIGAN_MAX - c.used} 次）`
                             : '立即把这张换成牌库里随机另一张');
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          mulliganInitialCard(idx);
        });
        item.appendChild(btn);

        initialHandCardsBody.appendChild(item);
      });

      // 状态行：已调度 n/3
      if (c.cards.length) {
        const left = Math.max(0, INITIAL_HAND_MULLIGAN_MAX - c.used);
        initialHandStatus.hidden = false;
        initialHandStatus.textContent = `已调度 ${c.used}/${INITIAL_HAND_MULLIGAN_MAX} 次` +
          (left > 0 ? `（还能调度 ${left} 次）` : '（调度次数已用完）');
      } else {
        initialHandStatus.hidden = true;
        initialHandStatus.textContent = '';
      }
    }

    /** 调度一次：立即从牌库随机换一张（只改工作副本，点「确定」才真正落地）
     *  · 每次调度都是一次「换牌」，整手共 3 次；同一张牌换过之后还能再换
     *  · 换成「不在当前初始手牌里」的牌库牌（已经换下场的那张也在可换池里）
     */
    function mulliganInitialCard(idx) {
      const c = initialHandContext;
      if (!c) return;
      const card = c.cards[idx];
      if (!card) return;
      if (c.used >= INITIAL_HAND_MULLIGAN_MAX) return;
      const state = getPlayerCardState(c.playerId);
      const shownIds = new Set(c.cards.map(x => x.id));
      const pool = (state.deck || []).filter(x => x && typeof x === 'object' && !shownIds.has(x.id));
      if (!pool.length) {
        addSystemChatMessage('【系统】牌库没有可以换的牌了');
        return;
      }
      const pick = pool[Math.floor(Math.random() * pool.length)];
      const oldName = card.name;
      card.id = pick.id;
      card.name = pick.name;
      card.curses = pick.curses ? pick.curses.map(x => ({ name: x.name, layers: x.layers })) : [];
      card.mulliganed = true;
      c.used++;
      c.swaps.push({ from: oldName, to: pick.name });
      renderInitialHandCards();
      addSystemChatMessage(`【系统】${getPlayerName(c.playerId)}调度了「${oldName}」→「${pick.name}」（${c.used}/${INITIAL_HAND_MULLIGAN_MAX}）`);
    }

    /** 抽取按钮：从牌库随机抽牌展示（此处不动牌库，只拿副本给人看） */
    initialHandDrawBtn.addEventListener('click', () => {
      if (!initialHandContext) return;
      const count = parseInt(initialHandCountInput.value, 10);
      if (isNaN(count) || count < 1) {
        initialHandCountInput.value = 1;
        return;
      }
      const state = getPlayerCardState(initialHandContext.playerId);
      const clamped = Math.min(count, state.deck.length);
      if (clamped < 1) return;
      initialHandCountInput.value = clamped;
      const drawn = drawInitialCards(initialHandContext.playerId, clamped);
      drawn.forEach(c => { c.mulliganed = false; });
      initialHandContext.cards = drawn;
      initialHandContext.used = 0;
      initialHandContext.swaps = [];
      broadcastSystemMsg(`【系统】${getPlayerName(initialHandContext.playerId)}观看了初始手牌...正在决定要调度的卡牌..`);
      renderInitialHandCards();
    });

    /** 确定按钮：把「调整后的初始手牌」抽入手牌，发系统消息 */
    initialHandConfirmBtn.addEventListener('click', () => {
      if (!initialHandContext) return;
      const { playerId, cards, used, swaps } = initialHandContext;
      if (!cards.length) {
        closeInitialHandDialog();
        return;
      }
      const state = getPlayerCardState(playerId);
      const playerName = getPlayerName(playerId);

      // 落地：把「当前看到的这几张」从牌库取出 → 抽到手牌。
      // 调度时只改了工作副本、牌库没动过，所以：
      //   · 被调度换掉的牌：一直留在牌库 → 天然就是「回牌库」
      //   · 用于替换的牌：这次才从牌库取出 → 跟着一起入手牌
      const picked = [];
      cards.forEach(shown => {
        const i = state.deck.findIndex(c => c && c.id === shown.id);
        if (i !== -1) picked.push(state.deck.splice(i, 1)[0]);
      });
      picked.forEach(card => pushCardToHand(playerId, card));

      updateDeckButtons(playerId);
      refreshOpenListDialog(playerId);
      syncDeckState(playerId);

      // 飞行动画：N张牌依次从牌库飞入手牌
      if (typeof CardFlight !== 'undefined') {
        CardFlight.flySeqAndBroadcast(playerId, picked.length, 'deck', null, 'hand', { interval: 0.18, arcHeight: 60 });
      }

      // === 系统消息：自己看详细（含调度记录），对手只看摘要 ===
      const totalCount = cards.length;
      const keptNames = cards.filter(c => !c.mulliganed).map(c => c.name);

      let detailMsg = `【系统】${playerName}抽取了${totalCount}张初始手牌`;
      if (keptNames.length > 0) {
        detailMsg += ` —— 保留：「${keptNames.join('」、「')}」`;
      }
      if (used > 0) {
        detailMsg += ` —— 调度 ${used} 张：` + swaps.map(s => `「${s.from}」→「${s.to}」`).join('、');
      }
      detailMsg += '（此消息仅自己可见）';

      const summaryMsg = `【系统】${playerName}抽了${totalCount}张初始手牌` + (used > 0 ? `（调度 ${used} 张）` : '');

      // 本地显示详细信息
      addSystemChatMessage(detailMsg);
      if (window.Undo && Undo.noteMessage) Undo.noteMessage('抽取初始手牌');

      // 发送给对手：仅摘要（isConnected 只在联机后才存在，必须带 typeof 判断）
      if (!isSoloMode && typeof isConnected === 'function' && isConnected() && typeof sendToPeer === 'function') {
        sendToPeer({ type: 'sysmsg', text: summaryMsg });
      }

      closeInitialHandDialog();
    });

    /** 取消按钮 */
    initialHandCancelBtn.addEventListener('click', closeInitialHandDialog);

    // Esc 关闭
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && initialHandOverlay && !initialHandOverlay.hidden) {
        closeInitialHandDialog();
      }
    });

    // 点击遮罩关闭
    initialHandOverlay.addEventListener('click', (e) => {
      if (e.target === initialHandOverlay) {
        closeInitialHandDialog();
      }
    });

    /** "初始手牌"按钮点击事件 */
    document.getElementById('card-list-initial-hand-btn').addEventListener('click', () => {
      if (!cardListContext || cardListContext.type !== 'hand') return;
      openInitialHandDialog(cardListContext.playerId);
    });

    // 输入框回车触发抽取
    initialHandCountInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        initialHandDrawBtn.click();
      }
    });

    // ================================================================
    //  坟场系统（机制：🪦 坟场 → 选牌手 → 入口按钮 → 坟场弹窗）
    //  查看/筛选/换位/使用/移回手牌/移回牌库/永久删除
    // ================================================================
    let graveTargets = {};       // playerId -> true（入口按钮开关）
    let graveCtx = null;         // { playerId } 当前打开的坟场
    let graveFilters = { use: true, discard: true, add: true };
    let graveActionMode = '';    // '' | 'use' | 'hand' | 'deck-top' | 'deck-random' | 'deck-bottom' | 'delete'
    let graveReorder = false;    // 换位拖动模式
    let graveOverlay = null;
    let graveDrag = null;        // { item, cur, moved }

    function _graveIsMobile() {
      return window.matchMedia('(max-width: 768px)').matches;
    }

    function _graveBtnOf(playerId) {
      return document.querySelector(`.btn-deck--grave[data-grave-player="${playerId}"]`);
    }

    /** 按钮文案：显示坟场牌数 */
    function _graveBtnText(playerId) {
      const st = typeof getPlayerCardState === 'function' ? getPlayerCardState(playerId) : null;
      const n = (st && Array.isArray(st.grave)) ? st.grave.length : 0;
      return _graveIsMobile() ? '🪦' + n : `🪦 坟场（${n}）`;
    }

    /** 刷新所有坟场入口按钮的牌数显示 */
    window.refreshGraveButtons = function() {
      document.querySelectorAll('.btn-deck--grave').forEach(function(b) {
        const pid = b.dataset.gravePlayer;
        if (!pid) return;
        b.textContent = _graveBtnText(pid);
      });
    };

    /** 机制：切换某玩家的坟场入口按钮（同步给双方） */
    window.setGraveyardTarget = function(playerId) {
      if (!playerId || playerId === '0') return;
      if (graveTargets[playerId]) {
        delete graveTargets[playerId];
        const b = _graveBtnOf(playerId);
        if (b) b.remove();
        if (graveCtx && graveCtx.playerId === playerId) _graveClose();
        broadcastSystemMsg(`【系统】玩家${getPlayerName(playerId)}关闭了坟场`);
        if (typeof sendToPeer === 'function') sendToPeer({ type: 'grave-target', playerId: playerId, enabled: false });
      } else {
        graveTargets[playerId] = true;
        _graveEnsureEntry(playerId);
        window.placeGraveButtons();
        broadcastSystemMsg(`【系统】玩家${getPlayerName(playerId)}开启了坟场`);
        if (typeof sendToPeer === 'function') sendToPeer({ type: 'grave-target', playerId: playerId, enabled: true });
      }
    };

    /** 远端应用坟场入口开关（不重复发系统消息） */
    window.applyRemoteGraveTarget = function(playerId, enabled) {
      if (!playerId || playerId === '0') return;
      if (enabled) {
        graveTargets[playerId] = true;
        _graveEnsureEntry(playerId);
      } else {
        delete graveTargets[playerId];
        const b = _graveBtnOf(playerId);
        if (b) b.remove();
        if (graveCtx && graveCtx.playerId === playerId) _graveClose();
      }
      window.placeGraveButtons();
    };

    /** 整局状态恢复（重连/观战）：按服务器保存的入口开关重建按钮 */
    window.applyGraveTargets = function(targets) {
      ['1', '2'].forEach(function(pid) {
        const on = !!(targets && targets[pid]);
        if (on && !graveTargets[pid]) {
          graveTargets[pid] = true;
          _graveEnsureEntry(pid);
        } else if (!on && graveTargets[pid]) {
          delete graveTargets[pid];
          const b = _graveBtnOf(pid);
          if (b) b.remove();
          if (graveCtx && graveCtx.playerId === pid) _graveClose();
        }
      });
      window.placeGraveButtons();
    };

    /** 导出用：当前坟场入口开关快照 */
    window.getGraveTargetsState = function() {
      return Object.assign({}, graveTargets);
    };

    /** 创建坟场入口按钮（初始位置） */
    function _graveEnsureEntry(playerId) {
      if (_graveBtnOf(playerId)) return;
      const zone = document.querySelector(`.player-zone[data-player="${playerId}"]`);
      if (!zone) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-deck btn-deck--grave';
      btn.dataset.gravePlayer = playerId;
      btn.textContent = _graveBtnText(playerId);
      btn.title = '打开坟场';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        _graveOpen(playerId);
      });
      const deckBtn = zone.querySelector('.btn-deck[data-action="deck"]');
      if (deckBtn && deckBtn.parentElement) deckBtn.parentElement.insertBefore(btn, deckBtn.nextSibling);
      else zone.appendChild(btn);
    }

    /** 布局函数调用：手机端放到信息条幻境按钮右边，桌面端放到牌库按钮右边 */
    window.placeGraveButtons = function() {
      const mobile = _graveIsMobile();
      Object.keys(graveTargets).forEach(function(pid) {
        if (!graveTargets[pid]) return;
        const zone = document.querySelector(`.player-zone[data-player="${pid}"]`);
        const btn = _graveBtnOf(pid);
        if (!zone || !btn) return;
        btn.textContent = _graveBtnText(pid);
        if (mobile) {
          const bar = zone.querySelector('.player-id-area');
          const realm = zone.querySelector('.btn-mobile-realm');
          if (!bar) return;
          bar.appendChild(btn);
          if (realm && bar.contains(realm)) bar.insertBefore(btn, realm.nextSibling);
        } else {
          const deckBtn = zone.querySelector('.btn-deck[data-action="deck"]');
          if (deckBtn && deckBtn.parentElement) deckBtn.parentElement.insertBefore(btn, deckBtn.nextSibling);
        }
      });
    };

    // ── 坟场弹窗 ──
    function _graveEnsureOverlay() {
      if (graveOverlay) return;
      graveOverlay = document.createElement('div');
      graveOverlay.className = 'grave-overlay';
      graveOverlay.hidden = true;
      graveOverlay.innerHTML = `
        <div class="grave-dialog">
          <div class="grave-dialog__header">
            <span class="grave-dialog__title" id="grave-dialog-title">🪦 坟场</span>
            <button type="button" class="grave-dialog__close" title="关闭">✕</button>
          </div>
          <div class="grave-filters" id="grave-filters">
            <button type="button" class="grave-filter-btn active" data-filter="use"><span>显示使用</span><span>过的牌</span></button>
            <button type="button" class="grave-filter-btn active" data-filter="discard"><span>显示弃置</span><span>过的牌</span></button>
            <button type="button" class="grave-filter-btn active" data-filter="add"><span>显示置入</span><span>进来的牌</span></button>
          </div>
          <div class="grave-dialog__body" id="grave-body"></div>
          <div class="grave-actions" id="grave-actions">
            <button type="button" class="grave-action-btn" data-action="reorder">换位</button>
            <button type="button" class="grave-action-btn" data-action="use">使用</button>
            <button type="button" class="grave-action-btn" data-action="hand">移回<br>手牌</button>
            <button type="button" class="grave-action-btn" data-action="delete">永久<br>删除</button>
          </div>
          <div class="grave-deck-row" id="grave-deck-row">
            <span class="grave-deck-label">移回牌库：</span>
            <button type="button" class="grave-action-btn grave-deck-btn" data-action="deck-top">牌库顶</button>
            <button type="button" class="grave-action-btn grave-deck-btn" data-action="deck-random">随机位置</button>
            <button type="button" class="grave-action-btn grave-deck-btn" data-action="deck-bottom">牌库底</button>
          </div>
          <div class="grave-add-row">
            <button type="button" class="grave-action-btn grave-add-btn">向坟场置入卡牌</button>
            <span class="grave-add-colon">：</span>
            <input type="text" class="grave-add-input" placeholder="输入牌名" maxlength="24">
            <span class="grave-add-msg"></span>
          </div>
        </div>`;
      document.body.appendChild(graveOverlay);
      graveOverlay.querySelector('.grave-dialog__close').addEventListener('click', _graveClose);
      // 手机端：拦截弹窗外滑动，防止滚动穿透到主战场（关闭只能点 ✕）
      graveOverlay.addEventListener('touchmove', (e) => {
        if (e.target.closest && e.target.closest('.grave-dialog')) return;
        e.preventDefault();
      }, { passive: false });
      // 筛选开关
      graveOverlay.querySelector('#grave-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.grave-filter-btn');
        if (!btn) return;
        const f = btn.dataset.filter;
        graveFilters[f] = !graveFilters[f];
        btn.classList.toggle('active', graveFilters[f]);
        _graveRenderList();
      });
      // 操作按钮（互斥）
      graveOverlay.querySelector('#grave-actions').addEventListener('click', (e) => {
        const btn = e.target.closest('.grave-action-btn');
        if (!btn) return;
        const act = btn.dataset.action;
        if (act === 'reorder') {
          graveReorder = !graveReorder;
          graveActionMode = '';   // 换位与其他模式互斥，始终取消其他高亮
        } else {
          graveActionMode = (graveActionMode === act) ? '' : act;
          graveReorder = false;
        }
        _graveUpdateActionUI();
        _graveRenderList();
      });
      // 移回牌库：牌库顶 / 随机位置 / 牌库底（互斥，选中后每条牌出现对应按钮）
      graveOverlay.querySelector('#grave-deck-row').addEventListener('click', (e) => {
        const btn = e.target.closest('.grave-action-btn');
        if (!btn) return;
        const act = btn.dataset.action;
        graveActionMode = (graveActionMode === act) ? '' : act;
        graveReorder = false;
        _graveUpdateActionUI();
        _graveRenderList();
      });
      // 置入卡牌：按钮 + 输入框回车
      graveOverlay.querySelector('.grave-add-btn').addEventListener('click', _graveAddCard);
      graveOverlay.querySelector('.grave-add-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); _graveAddCard(); }
      });
      // 列表：卡牌操作按钮 / 灵咒管理 / 换位拖动
      const body = document.getElementById('grave-body');
      body.addEventListener('click', (e) => {
        const btn = e.target.closest('.grave-item-btn, .btn-card-curse-add');
        if (btn) {
          const idx = parseInt(btn.dataset.graveIdx, 10);
          if (btn.dataset.graveAct === 'curse') _graveOpenCurse(idx);
          else _graveDoAction(idx);
          return;
        }
      });
      body.addEventListener('pointerdown', (e) => {
        if (!graveReorder || !graveCtx) return;
        if (typeof isSpectator !== 'undefined' && isSpectator) return;
        if (e.target.closest('.grave-item-btn, .btn-card-curse-add, .stack-inline__btn, .stack-inline__label--click')) return;
        const item = e.target.closest('.grave-item');
        if (!item) return;
        // 释放触摸指针的隐式捕获，否则 pointermove 永远只落在初始元素上（手机拖不动的根因）
        try {
          if (item.hasPointerCapture && item.hasPointerCapture(e.pointerId)) item.releasePointerCapture(e.pointerId);
        } catch (_) {}
        item.classList.add('grave-item--dragging');
        graveDrag = { item, cur: parseInt(item.dataset.graveIdx, 10), moved: false };
        e.preventDefault();
      });
      body.addEventListener('pointermove', (e) => {
        if (!graveDrag || !graveCtx) return;
        const state = getPlayerCardState(graveCtx.playerId);
        const grave = state.grave || [];
        // 手机端优先按坐标命中，桌面端用事件目标
        let hover = e.target && e.target.closest ? e.target.closest('.grave-item') : null;
        if (!hover || hover === graveDrag.item) {
          const el = document.elementFromPoint(e.clientX, e.clientY);
          hover = el && el.closest ? el.closest('.grave-item') : null;
        }
        if (!hover || hover === graveDrag.item) return;
        const targetIdx = parseInt(hover.dataset.graveIdx, 10);
        if (targetIdx === graveDrag.cur || grave[targetIdx] === undefined) return;
        const oldCur = graveDrag.cur;
        graveDrag.moved = true;
        const tmp = grave[oldCur];
        grave[oldCur] = grave[targetIdx];
        grave[targetIdx] = tmp;
        graveDrag.cur = targetIdx;
        // 只移动 DOM 节点，不重建列表（重建会触发手机端 pointercancel 导致拖不动）
        const list = hover.parentElement;
        if (list) {
          if (targetIdx > oldCur) list.insertBefore(graveDrag.item, hover.nextSibling);
          else list.insertBefore(graveDrag.item, hover);
        }
      });
      document.addEventListener('pointerup', (e) => {
        if (!graveDrag) return;
        const moved = graveDrag.moved;
        const dragItem = graveDrag.item;
        graveDrag = null;
        if (dragItem) dragItem.classList.remove('grave-item--dragging');
        if (moved && graveCtx) {
          const state = getPlayerCardState(graveCtx.playerId);
          if (typeof syncDeckStateForce === 'function') syncDeckStateForce(graveCtx.playerId);
          else if (typeof syncDeckState === 'function') syncDeckState(graveCtx.playerId);
          broadcastSystemMsg(`【系统】${getPlayerName(graveCtx.playerId)}调整了坟场顺序`);
          _graveRenderList();
        }
      });
      document.addEventListener('pointercancel', () => {
        if (graveDrag && graveDrag.item) graveDrag.item.classList.remove('grave-item--dragging');
        graveDrag = null;
      });
    }

    function _graveOpen(playerId) {
      _graveEnsureOverlay();
      graveCtx = { playerId };
      graveFilters = { use: true, discard: true, add: true };
      graveActionMode = '';
      graveReorder = false;
      // 观众：可查看，操作区置灰禁点
      if (typeof isSpectator !== 'undefined' && isSpectator) graveOverlay.classList.add('spec-view');
      else graveOverlay.classList.remove('spec-view');
      graveOverlay.querySelectorAll('.grave-filter-btn').forEach(b => b.classList.add('active'));
      document.getElementById('grave-dialog-title').textContent = `🪦 ${getPlayerName(playerId)} 的坟场`;
      _graveUpdateActionUI();
      _graveRenderList();
      graveOverlay.hidden = false;
      graveOverlay.style.display = 'flex';
    }

    function _graveClose() {
      if (!graveOverlay) return;
      graveOverlay.hidden = true;
      graveOverlay.style.display = 'none';
      graveCtx = null;
      graveActionMode = '';
      graveReorder = false;
      // 关闭弹窗后清掉置入提示
      const msgEl = graveOverlay.querySelector('.grave-add-msg');
      if (msgEl) { msgEl.textContent = ''; msgEl.className = 'grave-add-msg'; }
      const input = graveOverlay.querySelector('.grave-add-input');
      if (input) input.value = '';
    }

    function _graveUpdateActionUI() {
      if (!graveOverlay) return;
      graveOverlay.classList.toggle('reorder-mode', graveReorder);
      graveOverlay.querySelectorAll('.grave-action-btn').forEach(b => {
        const act = b.dataset.action;
        b.classList.toggle('active', act === 'reorder' ? graveReorder : (graveActionMode === act));
      });
    }

    function _graveActLabel(act) {
      return { use: '使用', hand: '移回', 'deck-top': '牌库顶', 'deck-random': '随机位置', 'deck-bottom': '牌库底', delete: '删除' }[act] || '';
    }

    function _graveRenderList() {
      const body = document.getElementById('grave-body');
      if (!body || !graveCtx) return;
      const state = getPlayerCardState(graveCtx.playerId);
      const grave = state.grave || [];
      let viewNo = 0;
      let html = '';
      grave.forEach(function(card, idx) {
        if (!card) return;
        const added = !!card._graveAdded;
        const used = !!card.used;
        if (added) { if (!graveFilters.add) return; }
        else if (used) { if (!graveFilters.use) return; }
        else { if (!graveFilters.discard) return; }
        viewNo++;
        const tag = added
          ? '<span class="grave-tag grave-tag--add">置入</span>'
          : used
            ? '<span class="grave-tag grave-tag--use">使用</span>'
            : '<span class="grave-tag grave-tag--discard">弃置</span>';
        const actionBtn = graveActionMode && !graveReorder
          ? `<button type="button" class="grave-item-btn" data-grave-idx="${idx}" data-grave-act="${graveActionMode}">${_graveActLabel(graveActionMode)}</button>`
          : '';
        const curseTagsHtml = (card.curses && card.curses.length)
          ? `<span class="card-list-item__curses grave-item__curses">` + card.curses.map(c => `<span class="card-list-curse-tag">⛓️${escapeHTML(c.name)}${curseQtyText(c.layers)}</span>`).join('') + `</span>`
          : '';
        const curseBtn = `<button type="button" class="btn-card-curse-add" data-grave-idx="${idx}" data-grave-act="curse" title="添加灵咒">➕</button>`;
        html += `<div class="grave-item${graveReorder ? ' grave-item--reorder' : ''}" data-grave-idx="${idx}">
          <span class="grave-item__no">${viewNo}</span>
          ${tag}
          <span class="grave-item__namewrap">
            <span class="card-list-item__name grave-item__name">${escapeHTML(_displayCardName(card.name || '未知卡牌'))}</span>
            ${curseTagsHtml}
          </span>
          <span class="grave-item__stackslot"></span>
          ${curseBtn}
          ${actionBtn}
        </div>`;
      });
      body.innerHTML = html || '<div class="grave-empty">坟场为空</div>';
      // 堆叠层数控件（自己可调、观众只读）：用 DOM 方式追加，避免拼字符串
      if (typeof window.StackManage === 'object') {
        const specNow = (typeof isSpectator !== 'undefined' && isSpectator);
        const gOwn = isViewingOwnCards(graveCtx.playerId) && !specNow;
        body.querySelectorAll('.grave-item').forEach(function (item) {
          const gIdx = parseInt(item.dataset.graveIdx, 10);
          const gCard = grave[gIdx];
          if (!gCard) return;
          if (!(window.StackManage.limitOf(graveCtx.playerId, gCard, gOwn) > 0)) return;
          const slot = item.querySelector('.grave-item__stackslot');
          if (!slot) return;
          let ctl = null;
          ctl = window.StackManage.buildInline(graveCtx.playerId, gCard, gOwn, function () {
            if (ctl && ctl.__stackRefresh) ctl.__stackRefresh();
          });
          slot.appendChild(ctl);
        });
      }
    }

    /** 坟场中某张牌的灵咒管理（复用通用灵咒面板） */
    function _graveOpenCurse(idx) {
      if (!graveCtx) return;
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      if (typeof openCursePanel !== 'function') return;
      const pid = graveCtx.playerId;
      const state = getPlayerCardState(pid);
      const card = (state.grave || [])[idx];
      if (!card) return;
      openCursePanel({
        getCurses: () => card.curses || [],
        setCurses: (curses) => {
          card.curses = curses;
          _graveRenderList();
          if (typeof syncDeckStateForce === 'function') syncDeckStateForce(pid);
          else if (typeof syncDeckState === 'function') syncDeckState(pid);
        },
        getLabel: () => card.name || '未知卡牌',
        getLocation: () => '坟场中的',
        getPlayerId: () => pid,
        isReadOnly: () => false,
      });
    }

    /** 向坟场置入卡牌（按钮/回车）：置入到最底部 */
    function _graveAddCard() {
      if (!graveCtx || !graveOverlay) return;
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      const input = graveOverlay.querySelector('.grave-add-input');
      const msgEl = graveOverlay.querySelector('.grave-add-msg');
      const name = (input && input.value) ? input.value.trim() : '';
      if (!name) {
        if (msgEl) { msgEl.textContent = '未输入卡牌名'; msgEl.className = 'grave-add-msg grave-add-msg--err'; }
        if (input) input.focus();
        return;
      }
      const pid = graveCtx.playerId;
      const state = getPlayerCardState(pid);
      if (!state.grave) state.grave = [];
      const card = createCard(name);
      card.used = false;           // 不按使用/弃置归类
      card._graveAdded = true;     // 标记为“置入”类型
      state.grave.push(card);      // 追加到最底部
      _graveFlyIn(pid);            // 动画：一张牌飞向坟场（双方同步）
      _graveRenderList();
      if (typeof window.refreshGraveButtons === 'function') window.refreshGraveButtons();
      if (typeof syncDeckStateForce === 'function') syncDeckStateForce(pid);
      else if (typeof syncDeckState === 'function') syncDeckState(pid);
      if (msgEl) { msgEl.textContent = '置入成功'; msgEl.className = 'grave-add-msg grave-add-msg--ok'; }
      if (input) input.value = '';
      broadcastSystemMsg(`【系统】${getPlayerName(pid)}向坟场置入了「${name}」`);
    }

    /** 坟场「使用」的实际执行体（协战牌由 Bond 选定分化牌后调用） */
    function _graveUseCommit(playerId, grave, idx, card, filterText) {
      const state = getPlayerCardState(playerId);
      const playerName = getPlayerName(playerId);
      const gi = grave.findIndex(c => c && c.id === card.id);
      if (gi === -1) return;
      // 从坟场使用：放回手牌走现有“使用牌”流程（不再回坟场、不重复播报）
      grave.splice(gi, 1);
      state.hand.push(card);
      window._graveUseInProgress = true;
      try {
        removeFromHand(playerId, card.id, 'use');
      } finally {
        window._graveUseInProgress = false;
      }
      // 跨玩家操作时强制同步给对方（removeFromHand 内部只同步己方）
      if (typeof syncDeckStateForce === 'function' && typeof isMyZone === 'function' && !isMyZone(playerId)) {
        syncDeckStateForce(playerId);
      }
      if (!window._bondUseInProgress) {
        broadcastSystemMsg(`【系统】${playerName}从坟场（${filterText}）使用了卡牌「${card.name}」`);
      }
      _graveRenderList();
    }

    function _graveDoAction(idx) {
      if (!graveCtx) return;
      if (typeof isSpectator !== 'undefined' && isSpectator) return;
      const playerId = graveCtx.playerId;
      const state = getPlayerCardState(playerId);
      const grave = state.grave || [];
      const card = grave[idx];
      if (!card) return;
      const playerName = getPlayerName(playerId);
      const filterText = (!graveFilters.use && graveFilters.discard) ? '弃置'
        : (graveFilters.use && !graveFilters.discard) ? '使用' : '全部';
      const syncAfter = function() {
        if (typeof syncDeckStateForce === 'function') syncDeckStateForce(playerId);
        else if (typeof syncDeckState === 'function') syncDeckState(playerId);
        if (typeof window.refreshGraveButtons === 'function') window.refreshGraveButtons();
      };

      if (graveActionMode === 'use') {
        // 协战牌：先弹分化窗（关闭 = 不使用，牌留在坟场）
        if (window.Bond && Bond.tryUse(playerId, card, () => _graveUseCommit(playerId, grave, idx, card, filterText))) return;
        _graveUseCommit(playerId, grave, idx, card, filterText);
      } else if (graveActionMode === 'hand') {
        grave.splice(idx, 1);
        state.hand.push(card);
        if (typeof updateDeckButtons === 'function') updateDeckButtons(playerId);
        if (typeof refreshOpenListDialog === 'function') refreshOpenListDialog(playerId);
        syncAfter();
        broadcastSystemMsg(`【系统】${playerName}将「${card.name}」从坟场移回了手牌`);
        _graveFlyTo(playerId, 'hand');
      } else if (graveActionMode === 'deck-top') {
        grave.splice(idx, 1);
        state.deck.unshift(card);
        if (typeof updateDeckButtons === 'function') updateDeckButtons(playerId);
        if (typeof refreshOpenListDialog === 'function') refreshOpenListDialog(playerId);
        syncAfter();
        broadcastSystemMsg(`【系统】${playerName}将「${card.name}」从坟场移回了牌库顶`);
        _graveFlyTo(playerId, 'deck');
      } else if (graveActionMode === 'deck-random') {
        grave.splice(idx, 1);
        insertCardAtRandomPosition(state.deck, card);
        if (typeof updateDeckButtons === 'function') updateDeckButtons(playerId);
        if (typeof refreshOpenListDialog === 'function') refreshOpenListDialog(playerId);
        syncAfter();
        broadcastSystemMsg(`【系统】${playerName}将「${card.name}」从坟场移回了牌库随机位置`);
        _graveFlyTo(playerId, 'deck');
      } else if (graveActionMode === 'deck-bottom') {
        grave.splice(idx, 1);
        state.deck.push(card);
        if (typeof updateDeckButtons === 'function') updateDeckButtons(playerId);
        if (typeof refreshOpenListDialog === 'function') refreshOpenListDialog(playerId);
        syncAfter();
        broadcastSystemMsg(`【系统】${playerName}将「${card.name}」从坟场移回了牌库底`);
        _graveFlyTo(playerId, 'deck');
      } else if (graveActionMode === 'delete') {
        grave.splice(idx, 1);
        if (typeof updateDeckButtons === 'function') updateDeckButtons(playerId);
        if (typeof refreshOpenListDialog === 'function') refreshOpenListDialog(playerId);
        syncAfter();
        broadcastSystemMsg(`【系统】${playerName}永久删除了坟场中的「${card.name}」`);
      }
      _graveRenderList();
    }

    /** 从坟场弹窗飞向手牌/牌库按钮（复用 CardFlight 通用飞行） */
    function _graveFlyTo(playerId, target) {
      if (typeof CardFlight === 'undefined' || !CardFlight.fly || !CardFlight._centerOf) return;
      const fromEl = document.querySelector('.grave-dialog');
      const toBtn = CardFlight.getPlayerBtn(playerId, target);
      if (!fromEl || !toBtn) return;
      const fromC = CardFlight._centerOf(fromEl);
      const toC = CardFlight._centerOf(toBtn);
      CardFlight.fly(fromC, toC, { duration: 0.5, arcHeight: 60 });
      if (CardFlight._broadcastAnim) {
        CardFlight._broadcastAnim({ action: 'fly-single', playerId: playerId, fromType: null, fromCoord: fromC, toType: null, toCoord: toC, opts: { duration: 0.5, arcHeight: 60 } });
      }
    }

    /** 置入坟场动画：从入口按钮下方飞入坟场按钮（复用置入手牌/牌库动画，双方同步） */
    function _graveFlyIn(playerId) {
      if (typeof CardFlight === 'undefined' || !CardFlight.flySeqAndBroadcast || !CardFlight.getPlayerBtn) return;
      const graveBtn = CardFlight.getPlayerBtn(playerId, 'grave');
      if (!graveBtn) return;
      const r = graveBtn.getBoundingClientRect();
      const srcY = playerId === '2' ? r.top - 150 : r.bottom + 150;
      CardFlight.flySeqAndBroadcast(playerId, 1, 'grave', { x: r.left + r.width / 2, y: srcY }, 'grave', { interval: 0.18, arcHeight: 60 });
    }

    // ================================================================
    //  检索系统（机制：🔍 检索 → 范围开关 → 发现/牌名 → 结果操作）
    //  检索来源：己方牌库。范围三组开关取交集。
    // ================================================================
    let searchOverlay = null;
    let searchMode = 'discover';   // '' | 'discover' | 'name'（勾选框二选一）
    let searchResults = [];        // 本次检索出的牌（牌库卡牌引用）
    let searchMethod = '发现';     // '发现' | '牌名'
    let searchHasResult = false;   // 是否已检索（控制「结束检索」按钮）
    let searchFilters = {
      shikigami: { all: true, neutral: false, names: [] },
      levels: { '1': true, '2': true, '3': true, '其他': true },
      types: { battle: true, spell: true, realm: true, form: true, bond: true, '其他': true },
      rarities: { 'R': true, 'SR': true, 'SSR': true, '其他': true },
      curses: { all: true, names: [] },
    };

    function _searchIsMobile() {
      return window.matchMedia('(max-width: 768px)').matches;
    }

    function _searchPid() {
      return (typeof localPlayerId !== 'undefined' && localPlayerId) ? localPlayerId : '1';
    }

    /** 己方场上的式神名（排除召唤物） */
    function _searchOwnShikigami() {
      const pid = _searchPid();
      const zone = document.querySelector(`.player-zone[data-player="${pid}"]`);
      if (!zone) return [];
      const names = [];
      zone.querySelectorAll('.card-slot').forEach(function(slot) {
        if (slot.dataset.slotType === 'summon') return;
        const ni = slot.querySelector('.card-name');
        const n = ni ? ni.value.trim() : '';
        if (n && names.indexOf(n) === -1) names.push(n);
      });
      return names;
    }

    /** 机制入口：打开检索弹窗（🔍 检索按钮调用） */
    window.openSearchDialog = function() {
      if (typeof isSpectator !== 'undefined' && isSpectator) {
        broadcastSystemMsg('【系统】观众不能使用检索');
        return;
      }
      _searchEnsureOverlay();
      searchOverlay.hidden = false;
      searchOverlay.style.display = 'flex';
      _searchSetMode(searchMode);
      _searchHideError();
      _searchRenderRanges();
      _searchRenderResults();
    };

    function _searchClose() {
      if (!searchOverlay) return;
      searchOverlay.hidden = true;
      searchOverlay.style.display = 'none';
      // 关闭弹窗并清空检索结果（保留范围设置）
      searchResults = [];
      searchHasResult = false;
      _searchRenderResults();
    }

    function _searchEnsureOverlay() {
      if (searchOverlay) return;
      searchOverlay = document.createElement('div');
      searchOverlay.className = 'search-overlay';
      searchOverlay.hidden = true;
      searchOverlay.innerHTML = `
        <div class="search-dialog">
          <div class="search-dialog__header">
            <span class="search-dialog__title">🔍 检索</span>
            <button type="button" class="search-dialog__close" title="结束检索并关闭">✕</button>
          </div>
          <div class="search-dialog__scroll">
            <div class="search-ranges">
              <div class="search-range-row">
                <span class="search-range-label">式神</span>
                <div class="search-range-opts" id="search-opts-shikigami"></div>
              </div>
              <div class="search-range-row">
                <span class="search-range-label">等级</span>
                <div class="search-range-opts" id="search-opts-level"></div>
              </div>
              <div class="search-range-row">
                <span class="search-range-label">类型</span>
                <div class="search-range-opts" id="search-opts-type"></div>
              </div>
              <div class="search-range-row">
                <span class="search-range-label">稀有度</span>
                <div class="search-range-opts" id="search-opts-rarity"></div>
              </div>
              <div class="search-range-row">
                <span class="search-range-label">灵咒</span>
                <div class="search-range-opts" id="search-opts-curse"></div>
              </div>
            </div>
            <div class="search-error" id="search-error" hidden></div>
            <div class="search-method" id="search-method-discover">
              <label class="search-method__check">
                <input type="checkbox" id="search-cb-discover"><span>发现</span>
              </label>
              <div class="search-method__body">
                <div class="search-method__row">
                  <label class="search-method__label">从 <input type="number" id="search-discover-count" min="1" value="1" disabled> 张牌中随机发现</label>
                </div>
                <div class="search-method__row search-method__row--go">
                  <button type="button" class="search-go-btn" id="search-go-discover" disabled>发现</button>
                </div>
              </div>
            </div>
            <div class="search-method" id="search-method-name">
              <label class="search-method__check">
                <input type="checkbox" id="search-cb-name"><span>牌名</span>
              </label>
              <div class="search-method__body">
                <div class="search-method__row">
                  <label class="search-method__label">检索具体牌：<input type="text" id="search-name-input" placeholder="具体牌名" disabled></label>
                </div>
                <div class="search-method__row search-method__row--go">
                  <button type="button" class="search-go-btn" id="search-go-name" disabled>确定</button>
                </div>
              </div>
            </div>
            <div class="search-dialog__body" id="search-body"></div>
          </div>
          <div class="search-footer">
            <button type="button" class="search-end-btn" id="search-end-btn" hidden>结束检索</button>
          </div>
        </div>`;
      document.body.appendChild(searchOverlay);

      // 关闭：✕ 与「结束检索」等价（清空结果、保留范围）
      searchOverlay.querySelector('.search-dialog__close').addEventListener('click', _searchClose);
      searchOverlay.querySelector('#search-end-btn').addEventListener('click', _searchClose);
      // 手机端：拦截弹窗外滑动，防止滚动穿透到主战场
      searchOverlay.addEventListener('touchmove', (e) => {
        if (e.target.closest && e.target.closest('.search-dialog')) return;
        e.preventDefault();
      }, { passive: false });
      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && searchOverlay && !searchOverlay.hidden) _searchClose();
      });

      // 勾选框二选一：勾选后内容可输入可点，未勾选灰置
      const cbDiscover = document.getElementById('search-cb-discover');
      const cbName = document.getElementById('search-cb-name');
      if (cbDiscover) cbDiscover.addEventListener('change', function() { _searchSetMode(this.checked ? 'discover' : ''); });
      if (cbName) cbName.addEventListener('change', function() { _searchSetMode(this.checked ? 'name' : ''); });

      // 范围开关
      searchOverlay.querySelector('.search-ranges').addEventListener('click', (e) => {
        const b = e.target.closest('.search-range-btn');
        if (!b) return;
        _searchHideError();
        const rg = b.dataset.rg, v = b.dataset.v;
        if (rg === 'shikigami') {
          if (v === 'all') {
            searchFilters.shikigami.all = !searchFilters.shikigami.all;
            if (searchFilters.shikigami.all) { searchFilters.shikigami.neutral = false; searchFilters.shikigami.names = []; }
          } else if (v === 'neutral') {
            searchFilters.shikigami.neutral = !searchFilters.shikigami.neutral;
            if (searchFilters.shikigami.neutral) searchFilters.shikigami.all = false;
          } else {
            const arr = searchFilters.shikigami.names;
            const i = arr.indexOf(v);
            if (i === -1) { arr.push(v); searchFilters.shikigami.all = false; }
            else arr.splice(i, 1);
          }
        } else if (rg === 'level') {
          searchFilters.levels[v] = !searchFilters.levels[v];
        } else if (rg === 'type') {
          searchFilters.types[v] = !searchFilters.types[v];
        } else if (rg === 'rarity') {
          searchFilters.rarities[v] = !searchFilters.rarities[v];
        } else if (rg === 'curse') {
          if (v === 'all') {
            searchFilters.curses.all = !searchFilters.curses.all;
            if (searchFilters.curses.all) searchFilters.curses.names = [];
          } else {
            const arr = searchFilters.curses.names;
            const i = arr.indexOf(v);
            if (i === -1) { arr.push(v); searchFilters.curses.all = false; }
            else arr.splice(i, 1);
          }
        }
        _searchRenderRanges();
      });

      // 发现 / 牌名检索（按钮禁用时不响应）
      document.getElementById('search-go-discover').addEventListener('click', function() {
        if (searchMode === 'discover') _searchDiscover();
      });
      document.getElementById('search-go-name').addEventListener('click', function() {
        if (searchMode === 'name') _searchByName();
      });
      document.getElementById('search-discover-count').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (searchMode === 'discover') _searchDiscover(); }
      });
      document.getElementById('search-name-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (searchMode === 'name') _searchByName(); }
      });

      // 结果操作
      document.getElementById('search-body').addEventListener('click', (e) => {
        const btn = e.target.closest('.search-item-btn');
        if (!btn) return;
        const card = searchResults[parseInt(btn.dataset.si, 10)];
        if (!card) return;
        if (btn.dataset.act === 'use') _searchUseCard(card);
        else _searchAddHand(card);
      });
    }

    /** 勾选框二选一：同步勾选状态与输入框/按钮灰置，并展开/收起对应卡片 */
    function _searchSetMode(mode) {
      searchMode = mode || '';
      const cbD = document.getElementById('search-cb-discover');
      const cbN = document.getElementById('search-cb-name');
      const inD = document.getElementById('search-discover-count');
      const inN = document.getElementById('search-name-input');
      const goD = document.getElementById('search-go-discover');
      const goN = document.getElementById('search-go-name');
      const mdD = document.getElementById('search-method-discover');
      const mdN = document.getElementById('search-method-name');
      if (cbD) cbD.checked = (searchMode === 'discover');
      if (cbN) cbN.checked = (searchMode === 'name');
      if (inD) inD.disabled = (searchMode !== 'discover');
      if (inN) inN.disabled = (searchMode !== 'name');
      if (goD) goD.disabled = (searchMode !== 'discover');
      if (goN) goN.disabled = (searchMode !== 'name');
      if (mdD) mdD.classList.toggle('open', searchMode === 'discover');
      if (mdN) mdN.classList.toggle('open', searchMode === 'name');
    }

    function _searchRenderRanges() {
      const f = searchFilters;
      const optsShiki = document.getElementById('search-opts-shikigami');
      const optsLevel = document.getElementById('search-opts-level');
      const optsType = document.getElementById('search-opts-type');
      const optsRarity = document.getElementById('search-opts-rarity');
      if (!optsShiki || !optsLevel || !optsType || !optsRarity) return;
      let html = `<button type="button" class="search-range-btn${f.shikigami.all ? ' active' : ''}" data-rg="shikigami" data-v="all">全部</button>`;
      html += `<button type="button" class="search-range-btn${f.shikigami.neutral ? ' active' : ''}" data-rg="shikigami" data-v="neutral">中立牌</button>`;
      _searchOwnShikigami().forEach(function(n) {
        html += `<button type="button" class="search-range-btn${f.shikigami.names.indexOf(n) !== -1 ? ' active' : ''}" data-rg="shikigami" data-v="${escapeHTML(n)}">${escapeHTML(n)}</button>`;
      });
      optsShiki.innerHTML = html;

      html = '';
      ['1', '2', '3', '其他'].forEach(function(lv) {
        html += `<button type="button" class="search-range-btn${f.levels[lv] ? ' active' : ''}" data-rg="level" data-v="${lv}">${lv === '其他' ? '其他' : lv + '级'}</button>`;
      });
      optsLevel.innerHTML = html;

      html = '';
      const typeNames = { battle: '战斗', spell: '法术', realm: '幻境', form: '形态', bond: '协战', '其他': '其他' };
      Object.keys(typeNames).forEach(function(t) {
        html += `<button type="button" class="search-range-btn${f.types[t] ? ' active' : ''}" data-rg="type" data-v="${t}">${typeNames[t]}</button>`;
      });
      optsType.innerHTML = html;

      html = '';
      ['R', 'SR', 'SSR', '其他'].forEach(function(r) {
        html += `<button type="button" class="search-range-btn${f.rarities[r] ? ' active' : ''}" data-rg="rarity" data-v="${r}">${r}</button>`;
      });
      optsRarity.innerHTML = html;

      // 灵咒组：全部 + 当前牌库现有灵咒（多选，命中任一即可；「全部」= 不限制）
      const optsCurse = document.getElementById('search-opts-curse');
      if (optsCurse) {
        const curseMap = _collectDeckCurses(_searchPid());
        // 清理已不存在于牌库的灵咒选择
        f.curses.names = f.curses.names.filter(function(n) { return curseMap.has(n); });
        let h = `<button type="button" class="search-range-btn${f.curses.all ? ' active' : ''}" data-rg="curse" data-v="all">全部</button>`;
        curseMap.forEach(function(count, name) {
          h += `<button type="button" class="search-range-btn${f.curses.names.indexOf(name) !== -1 ? ' active' : ''}" data-rg="curse" data-v="${escapeHTML(name)}">${escapeHTML(name)}（${count}）</button>`;
        });
        if (!curseMap.size) h += `<span class="search-range-empty">（牌库中暂无灵咒）</span>`;
        optsCurse.innerHTML = h;
      }
    }

    /** 三个维度范围取交集，筛己方牌库 */
    function _searchFilteredDeck() {
      const pid = _searchPid();
      const state = getPlayerCardState(pid);
      const deck = state.deck || [];
      const f = searchFilters;
      const KNOWN_TYPES = ['battle', 'spell', 'realm', 'form', 'bond'];
      const out = [];
      deck.forEach(function(card) {
        if (!card || typeof card !== 'object') return;
        const db = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(card.name) : null;
        const typeRaw = (db && db.type) || card.type || '';
        const levelRaw = (db && db.level) || card.level || null;
        const isBond = !!(db && db.type === 'bond');
        const bondOwners = (isBond && Array.isArray(db.bondOwners)) ? db.bondOwners.filter(Boolean).map(String) : [];
        const owners = isBond
          ? (bondOwners.length ? bondOwners : [String((db && db.owner) || card.owner || '').trim()].filter(Boolean))
          : ([String(card.owner || (db && db.owner) || '').trim()].filter(Boolean));
        const dbRarity = (db && db.rarity) || card.rarity || '';
        // 未记录的等级/类型/稀有度归入「其他」
        const type = KNOWN_TYPES.indexOf(typeRaw) !== -1 ? typeRaw : '其他';
        const level = (levelRaw === 1 || levelRaw === 2 || levelRaw === 3) ? String(levelRaw) : '其他';
        const rarity = (dbRarity === 'R' || dbRarity === 'SR' || dbRarity === 'SSR') ? dbRarity : '其他';
        if (!f.types[type]) return;
        if (!f.levels[level]) return;
        if (!f.rarities[rarity]) return;
        if (!f.curses.all) {
          const hasCurse = (card.curses || []).some(function(x) { return x && f.curses.names.indexOf(x.name) !== -1; });
          if (!hasCurse) return;
        }
        if (f.shikigami.all) { out.push(card); return; }
        const isNeutral = (!owners.length || owners.every(o => o === '中立' || o === '无相'));
        if (isNeutral) {
          if (f.shikigami.neutral) out.push(card);
          return;
        }
        if (owners.some(o => f.shikigami.names.indexOf(o) !== -1)) out.push(card);
      });
      return out;
    }

    function _searchValidate() {
      const f = searchFilters;
      const anyLevel = f.levels['1'] || f.levels['2'] || f.levels['3'] || f.levels['其他'];
      const anyType = f.types.battle || f.types.spell || f.types.realm || f.types.form || f.types.bond || f.types['其他'];
      const anyShiki = f.shikigami.all || f.shikigami.neutral || f.shikigami.names.length > 0;
      const anyRarity = f.rarities['R'] || f.rarities['SR'] || f.rarities['SSR'] || f.rarities['其他'];
      const anyCurse = f.curses.all || f.curses.names.length > 0;
      if (!anyLevel || !anyType || !anyShiki || !anyRarity || !anyCurse) {
        _searchShowError('请每种范围至少选择一个');
        return false;
      }
      return true;
    }

    /** 界面内红字提示（不发系统消息） */
    function _searchShowError(text) {
      const el = document.getElementById('search-error');
      if (!el) return;
      el.textContent = text;
      el.hidden = false;
    }

    function _searchHideError() {
      const el = document.getElementById('search-error');
      if (el) el.hidden = true;
    }

    function _searchDiscover() {
      _searchHideError();
      if (!_searchValidate()) return;
      const input = document.getElementById('search-discover-count');
      let x = parseInt(input && input.value, 10);
      if (isNaN(x) || x < 1) x = 1;
      const pool = _searchFilteredDeck().slice();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
      }
      searchResults = pool.slice(0, x);
      searchMethod = '发现';
      searchHasResult = true;
      broadcastSystemMsg(`【系统】${getPlayerName(_searchPid())}通过发现检索了牌`);
      _searchRenderResults();
    }

    function _searchByName() {
      _searchHideError();
      if (!_searchValidate()) return;
      const input = document.getElementById('search-name-input');
      const name = (input && input.value) ? input.value.trim() : '';
      if (!name) {
        _searchShowError('请输入牌名');
        return;
      }
      const pool = _searchFilteredDeck().filter(function(c) { return c && c.name === name; });
      // 同名牌全部列出（牌库里有几张就显示几张，按牌库顺序），不再只随机取一张
      searchResults = pool;
      searchMethod = '牌名';
      searchHasResult = true;
      broadcastSystemMsg(`【系统】${getPlayerName(_searchPid())}通过牌名检索了牌`);
      _searchRenderResults();
    }

    /** 检索结果：取卡牌的等级/类型/稀有度/结附灵咒标签（查库优先，牌面兜底；没有的不显示） */
    function _searchCardMeta(card) {
      if (!card || typeof card !== 'object') return '';
      const db = (typeof CardDB !== 'undefined' && CardDB.lookupExact) ? CardDB.lookupExact(card.name) : null;
      const lv = (db && db.level != null) ? db.level : card.level;
      const tp = (db && db.type) ? db.type : card.type;
      const rr = (db && db.rarity) ? db.rarity : card.rarity;
      const out = [];
      if (lv === 1 || lv === 2 || lv === 3) out.push('Lv.' + lv);
      const tnames = { battle: '战斗', spell: '法术', realm: '幻境', form: '形态' };
      if (tp && tnames[tp]) out.push(tnames[tp]);
      if (rr === 'R' || rr === 'SR' || rr === 'SSR') out.push(rr);
      (card.curses || []).forEach(function(x) {
        if (x && x.name) out.push('⛓️' + x.name + '×' + x.layers);
      });
      return out.map(function(t) { return '<span class="search-item__tag">' + escapeHTML(t) + '</span>'; }).join('');
    }

    function _searchRenderResults() {
      const body = document.getElementById('search-body');
      const endBtn = document.getElementById('search-end-btn');
      if (!body) return;
      if (endBtn) endBtn.hidden = !searchHasResult;
      if (!searchOverlay || searchOverlay.hidden) return;
      if (searchResults.length === 0) {
        body.innerHTML = `<div class="search-empty">${searchHasResult ? '检索完成，没有可检索的卡牌' : '设置范围后，点击「发现」或「牌名」开始检索'}</div>`;
        return;
      }
      let html = '';
      searchResults.forEach(function(card, i) {
        const tags = _searchCardMeta(card);
        html += `<div class="search-item">
          <span class="search-item__no">${i + 1}</span>
          <div class="search-item__main">
            <span class="search-item__name">${escapeHTML(_displayCardName(card.name || '未知卡牌'))}</span>
            ${tags ? '<span class="search-item__tags">' + tags + '</span>' : ''}
          </div>
          <span class="search-item__btns">
            <button type="button" class="search-item-btn search-item-btn--use" data-si="${i}" data-act="use">使用</button>
            <button type="button" class="search-item-btn" data-si="${i}" data-act="hand">加入手牌</button>
          </span>
        </div>`;
      });
      body.innerHTML = html;
    }

    /** 从结果中移除某张牌并刷新列表 */
    function _searchDropCard(card) {
      searchResults = searchResults.filter(function(c) { return c && c.id !== card.id; });
      _searchRenderResults();
    }

    function _searchUseCard(card) {
      const pid = _searchPid();
      // 协战牌：先弹分化窗（关闭 = 不使用，牌子留在牌库原位）
      if (window.Bond && Bond.tryUse(pid, card, () => _searchUseCardCommit(pid, card))) return;
      _searchUseCardCommit(pid, card);
    }

    /** 检索「使用」的实际执行体（协战牌由 Bond 选定分化牌后调用） */
    function _searchUseCardCommit(pid, card) {
      const state = getPlayerCardState(pid);
      const idx = state.deck.findIndex(function(c) { return c && c.id === card.id; });
      if (idx === -1) { _searchDropCard(card); return; }
      state.deck.splice(idx, 1);
      state.hand.push(card);
      // 复用现有“使用牌”流程（形态/幻境/觉醒/进坟场等），播报由检索逻辑统一发
      window._searchUseInProgress = true;
      try {
        removeFromHand(pid, card.id, 'use');
      } finally {
        window._searchUseInProgress = false;
      }
      // 协战牌由 Bond 统一播报，这里跳过（避免两条消息）
      if (!window._bondUseInProgress) {
        broadcastSystemMsg(`【系统】${getPlayerName(pid)}通过检索从牌库使用了卡牌「${card.name}」`);
      }
      _searchDropCard(card);
    }

    function _searchAddHand(card) {
      const pid = _searchPid();
      const state = getPlayerCardState(pid);
      const idx = state.deck.findIndex(function(c) { return c && c.id === card.id; });
      if (idx === -1) { _searchDropCard(card); return; }
      state.deck.splice(idx, 1);
      state.hand.push(card);
      updateDeckButtons(pid);
      refreshOpenListDialog(pid);
      syncDeckState(pid);
      // 飞行动画：牌库 → 手牌（与抽牌动画一致）
      if (typeof CardFlight !== 'undefined') {
        CardFlight.flyAndBroadcast(pid, 'deck', 'hand');
      }
      // 加入手牌是隐藏信息：牌名仅自己可见，双方只看到“加入了一张手牌”
      broadcastSystemMsg(`【系统】${getPlayerName(pid)}从牌库通过${searchMethod}检索加入了一张手牌`);
      if (typeof addSystemChatMessage === 'function') {
        addSystemChatMessage(`【系统】检索：加入了手牌「${card.name}」（此信息仅你可见）`);
      }
      _searchDropCard(card);
    }
