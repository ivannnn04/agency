import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ownerAccess } from '@/lib/ownerAuth'
import MyMoney from '@/components/my-money/MyMoney'

// The owner's private finances. There is no link to this page anywhere in the
// app; everyone except the owner gets the ordinary "not found" page.

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  if (await ownerAccess() !== 'owner') return {}
  return {
    title: 'Мої фінанси',
    manifest: '/icons/money.webmanifest',
    appleWebApp: { capable: true, title: 'Фінанси', statusBarStyle: 'black' },
    robots: { index: false, follow: false },
  }
}

export default async function MyMoneyPage() {
  const access = await ownerAccess()
  if (access === 'no') notFound()
  if (access === 'setup') {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 bg-gray-50">
        <div className="max-w-sm bg-white border border-gray-200 rounded-2xl p-6 text-sm text-gray-700 leading-relaxed">
          <h1 className="text-lg font-semibold text-gray-900 mb-2">Залишився один крок</h1>
          <p>
            Сюди входять кілька адмінів, тож сторінка має знати, хто власник. У Vercel відкрий
            Settings → Environment Variables, додай <b>OWNER_EMAIL</b> зі своєю поштою Google і зроби Redeploy.
          </p>
        </div>
      </div>
    )
  }
  return <MyMoney />
}
