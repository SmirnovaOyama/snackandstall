// The back office: the way in, the bar with its four pages, and the page under it.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import Tabs, { useSwitchAnimation, type TabItem } from '../components/Tabs.tsx';
import { api, Refused } from '../lib/api.ts';
import { go, usePath } from '../lib/router.ts';
import { reducedMotion } from '../lib/spring.ts';
import type { Session } from '../shared/api.ts';
import './admin.css';
import { Failed, SignedIn, useSlow } from './parts.tsx';
import Reviews from './Reviews.tsx';
import Settings from './Settings.tsx';
import Vendors from './Vendors.tsx';
import { forget, unsaved } from './fields.ts';

/** The map and all that draws it come along only when the map is opened. */
const Editor = lazy(() => import('./editor/Editor.tsx').catch(() => ({ default: NoEditor })));
const NoEditor = () => (
    <div className="admin-column pt-8">
        <Failed words="地图没有载入，请检查网络后再试一次。" again={() => location.reload()} />
    </div>
);

type Page = 'map' | 'vendors' | 'reviews' | 'settings';
const TABS: readonly TabItem<Page>[] = [
    { id: 'map', label: '地图' },
    { id: 'vendors', label: '摊主' },
    { id: 'reviews', label: '评价' },
    { id: 'settings', label: '设置' },
];
const ORDER = TABS.map(t => t.id);
const addressOf = (p: Page): string => (p === 'map' ? '/admin' : `/admin/${p}`);
const pageIn = (path: string): Page => ORDER.find(p => p !== 'map' && path.startsWith(`/admin/${p}`)) ?? 'map';

/** Stays on the page for a plain click, and leaves the browser every other kind. */
const toStreet = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go('/');
};

function SignIn({ configured, again, onDone }: { configured: boolean; /** The session ran out over an open page. */ again: boolean; onDone: (s: Session) => void }) {
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const slow = useSlow(busy);
    const field = useRef<HTMLInputElement>(null);

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (busy) return;
        if (!password) {
            setError('请填写密码。');
            field.current?.focus();
            return;
        }
        setBusy(true);
        setError('');
        try {
            onDone(await api.signIn(password));
        } catch (e) {
            setError(e instanceof Refused ? e.message : '没有成功，请再试一次。');
            setBusy(false);
            field.current?.select();
        }
    }

    return (
        <main className="admin-column flex min-h-full flex-col">
            <div className="mx-auto w-full max-w-xs pt-[24vh] pb-16">
                <h1 className="text-[1.625rem] leading-8 font-semibold tracking-[-0.02em]">后台</h1>
                {configured && again && <p className="mt-2 text-sm text-[var(--text-muted)]">登录已经过期，请再登录一次。没有保存的内容不会丢。</p>}
                {configured ? (
                    <form className="mt-6" onSubmit={submit} noValidate>
                        <input type="text" name="username" autoComplete="username" value="admin" readOnly hidden />
                        <label className="field-label" htmlFor="admin-password">
                            密码
                        </label>
                        <input
                            ref={field}
                            id="admin-password"
                            type="password"
                            className="input-base"
                            autoComplete="current-password"
                            autoFocus
                            value={password}
                            aria-invalid={Boolean(error)}
                            aria-describedby="admin-password-hint"
                            onChange={e => {
                                setPassword(e.target.value);
                                setError('');
                            }}
                        />
                        <p id="admin-password-hint" className="field-hint is-error min-h-[1.125rem]" role="alert">
                            {error}
                        </p>
                        <div className="mt-4 flex items-center gap-2">
                            <button type="submit" className="btn-primary tap-target" disabled={busy}>
                                {slow ? '正在登录' : '登录'}
                            </button>
                            <a href="/" className="btn-ghost tap-target" onClick={toStreet}>
                                查看网页
                            </a>
                        </div>
                    </form>
                ) : (
                    <>
                        <p className="mt-3 text-sm text-[var(--text-muted)]">服务器还没有设置后台密码，现在不能登录。</p>
                        <a href="/" className="btn-secondary mt-6" onClick={toStreet}>
                            查看网页
                        </a>
                    </>
                )}
            </div>
        </main>
    );
}

function Bar({ page, onSignOut }: { page: Page; onSignOut: () => void }) {
    const strip = useRef<HTMLDivElement>(null);
    const opened = useRef(false);
    // On a narrow phone the tabs scroll sideways: the chosen one stays in sight.
    useEffect(() => {
        const row = strip.current;
        const tab = row?.querySelector('[aria-selected="true"]');
        if (!row || !tab) return;
        const [r, t] = [row.getBoundingClientRect(), tab.getBoundingClientRect()];
        row.scrollBy({ left: t.left + t.width / 2 - r.left - r.width / 2, behavior: opened.current && !reducedMotion() ? 'smooth' : 'instant' });
        opened.current = true;
    }, [page]);
    return (
        <header className="admin-bar">
            <span className="shrink-0 text-sm font-semibold tracking-[-0.02em]">后台</span>
            <div ref={strip} className="admin-tabs scrollbar-hide">
                <Tabs tabs={TABS} value={page} onChange={p => go(addressOf(p))} />
            </div>
            <div className="-me-2.5 flex shrink-0 items-center">
                <a href="/" className="btn-ghost tap-target" onClick={toStreet}>
                    查看网页
                </a>
                <button type="button" className="btn-ghost tap-target" onClick={onSignOut}>
                    退出
                </button>
            </div>
        </header>
    );
}

export default function Admin() {
    const page = pageIn(usePath());
    const enter = useSwitchAnimation(page, ORDER);
    const [session, setSession] = useState<Session | null>(null);
    const [failed, setFailed] = useState('');
    // Once in, a session that runs out only covers the page with the way in:
    // what was being written is still there after signing in again.
    const [since, setSince] = useState(0);

    const check = useCallback(() => {
        setFailed('');
        api.session().then(
            s => {
                setSession(s);
                if (s.signedIn) setSince(n => n || 1);
            },
            e => setFailed(e instanceof Refused ? e.message : '没有成功，请再试一次。'),
        );
    }, []);
    useEffect(check, [check]);

    const expired = useCallback(() => setSession(s => (s?.signedIn ? { ...s, signedIn: false } : s)), []);
    const signedIn = useMemo(() => ({ expired, since }), [expired, since]);
    // Coming back to the page after a while: is this still the same session?
    const inside = session?.signedIn ?? false;
    useEffect(() => {
        if (!inside) return;
        let last = Date.now();
        const look = () => {
            if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return;
            last = Date.now();
            api.session().then(s => !s.signedIn && expired(), () => {});
        };
        document.addEventListener('visibilitychange', look);
        return () => document.removeEventListener('visibilitychange', look);
    }, [inside, expired]);

    useEffect(() => {
        const title = document.title;
        document.title = '后台';
        const leaving = (e: BeforeUnloadEvent) => unsaved() && e.preventDefault();
        window.addEventListener('beforeunload', leaving);
        return () => {
            document.title = title;
            window.removeEventListener('beforeunload', leaving);
        };
    }, []);

    async function signOut() {
        const s = await api.signOut().catch(() => null);
        if (!s) return check();
        forget();
        setSince(0);
        setSession(s);
    }

    return (
        <div className="admin">
            {since > 0 && (
                <SignedIn.Provider value={signedIn}>
                    <div className="flex h-full flex-col" inert={!inside} style={{ visibility: inside ? undefined : 'hidden' }}>
                        <Bar page={page} onSignOut={signOut} />
                        {page === 'map' ? (
                            <main className="relative min-h-0 flex-1">
                                <Suspense>
                                    <Editor />
                                </Suspense>
                            </main>
                        ) : (
                            <main key={page} className="admin-page" data-scroller>
                                <div className={`admin-column pt-8 pb-24 ${enter}`}>
                                    {page === 'vendors' ? <Vendors /> : page === 'reviews' ? <Reviews /> : <Settings />}
                                </div>
                            </main>
                        )}
                    </div>
                </SignedIn.Provider>
            )}
            {session && !inside && (
                <div className="absolute inset-0 overflow-y-auto bg-[var(--bg)]">
                    <SignIn
                        configured={session.configured}
                        again={since > 0}
                        onDone={s => {
                            setSession(s);
                            setSince(n => n + 1);
                        }}
                    />
                </div>
            )}
            {failed && (
                <div className="admin-column pt-[24vh]">
                    <Failed words={failed} again={check} />
                </div>
            )}
        </div>
    );
}
