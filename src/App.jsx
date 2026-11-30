import { lazy, Suspense } from 'react'
import { StoreProvider, useStore } from './store/StoreProvider.jsx'
import { UIProvider } from './store/UIProvider.jsx'
import { useRoute } from './lib/router.js'
import { Spinner } from './components/ui/primitives.jsx'
import TabBar from './components/layout/TabBar.jsx'
import AuthScreen from './components/auth/AuthScreen.jsx'
import GroupsList from './components/groups/GroupsList.jsx'
import GroupDetail from './components/groups/GroupDetail.jsx'

const GroupSettings = lazy(() => import('./components/groups/GroupSettings.jsx'))
const BalancesView = lazy(() => import('./components/groups/BalancesView.jsx'))
const ExpenseDetail = lazy(() => import('./components/expenses/ExpenseDetail.jsx'))
const FriendsView = lazy(() => import('./components/friends/FriendsView.jsx'))
const FriendDetail = lazy(() => import('./components/friends/FriendDetail.jsx'))
const ActivityView = lazy(() => import('./components/activity/ActivityView.jsx'))
const AccountView = lazy(() => import('./components/account/AccountView.jsx'))

export default function App() {
  return (
    <StoreProvider>
      <UIProvider>
        <Shell />
      </UIProvider>
    </StoreProvider>
  )
}

function Shell() {
  const { user, authReady, service } = useStore()
  const route = useRoute()

  if (!user && !authReady) return <Splash />
  if (!user && service.capabilities.auth) return <AuthScreen />
  if (!user) return <Splash />

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <Suspense fallback={<Splash inline />}>
          <Screen route={route} />
        </Suspense>
      </div>
      <TabBar route={route} />
    </div>
  )
}

function Screen({ route }) {
  const [a, b, c] = route.parts
  switch (a) {
    case 'group':
      if (c === 'settings') return <GroupSettings key={b} groupId={b} />
      if (c === 'balances') return <BalancesView key={b} groupId={b} />
      return <GroupDetail key={b} groupId={b} />
    case 'expense':
      return <ExpenseDetail key={b} expenseId={b} />
    case 'friends':
      return <FriendsView />
    case 'friend':
      return <FriendDetail friendKey={decodeURIComponent(b || '')} />
    case 'activity':
      return <ActivityView query={route.query} />
    case 'account':
      return <AccountView />
    default:
      return <GroupsList />
  }
}

function Splash({ inline }) {
  return (
    <div className={inline ? 'flex h-full items-center justify-center' : 'flex h-full flex-col items-center justify-center gap-4'}>
      {!inline && <img src="icons/icon.svg" alt="" className="h-16 w-16 rounded-2xl" />}
      <Spinner />
    </div>
  )
}
