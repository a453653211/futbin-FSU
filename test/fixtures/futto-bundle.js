// Follows the public interface exercised by the full 27.5.1 bundle regression.
(() => {
    const installed = new WeakMap();
    const hooks = {
        hookPrototype(ctor, method, wrapper) {
            const target = ctor.prototype;
            const original = target[method];
            if (typeof original !== 'function') throw new Error('Missing fixture hook target: ' + method);
            const methods = installed.get(target) || new Set();
            installed.set(target, methods); methods.add(method);
            target[method] = function (...args) { return wrapper.call(this, original.bind(this), ...args); };
        },
        hasHook: (prototype, method) => !!installed.get(prototype)?.has(method)
    };
    hooks.hookPrototype(UTSBCSquadDetailPanelViewController, 'initWithSBCSet', function (next, ...args) {
        const result = next(...args);
        const exchange = this.getView()?._btnExchange?.getRootElement();
        if (exchange && !this._stubFutto) {
            const smartFillBtn = document.createElement('button');
            smartFillBtn.textContent = 'FUTTO Smart Fill';
            exchange.before(smartFillBtn);
            this._stubFutto = { smartFillBtn };
        }
        return result;
    });
    const operation = async () => ({ called: true });
    unsafeWindow.fto = {
        hooks, key: '_stubFutto', info: { release: { version: '27.5.1' } },
        api: {
            sbcHelper: { oneClickSolveSBC: operation, smartFillChallenge: operation,
                createVirtualChallenge(challenge) {
                    const clone = new UTSBCChallengeEntity({ requirements: challenge.eligibilityRequirements });
                    clone.squad.setPlayers(challenge.squad.getPlayers().map(s => s.getItem()));
                    return clone;
                } },
            sbcHistory: { undo: operation },
            marketHelper: { buyConceptPlayers: operation },
            playerHelper: { movePlayers: operation }
        }
    };
})();
