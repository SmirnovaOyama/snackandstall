import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { watchInputMode } from './lib/inputMode.ts';
import { usePath } from './lib/router.ts';
import './styles/index.css';

const Street = lazy(() => import('./public/Street.tsx'));
const Admin = lazy(() => import('./admin/Admin.tsx'));

function Page() {
    const admin = /^\/admin(\/|$)/.test(usePath());
    return <Suspense>{admin ? <Admin /> : <Street />}</Suspense>;
}

watchInputMode();
createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <Page />
    </StrictMode>,
);
