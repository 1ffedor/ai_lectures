import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { LegacyTrainerPage } from './LegacyTrainerPage'
import { SimulationTrainerPage } from './SimulationTrainerPage'

export function TrainerPage() {
  const [params] = useSearchParams()
  const [tokenwave, setTokenwave] = useState<boolean | null>(null)
  useEffect(() => {
    api.trainerModels().then((result) => setTokenwave(Boolean(result.tokenwave)))
      .catch(() => setTokenwave(false))
  }, [])
  if (params.get('simulation') || tokenwave === true) return <SimulationTrainerPage />
  if (tokenwave === null) return <p className="p-6 text-sm text-neutral-500">Загрузка…</p>
  return <LegacyTrainerPage />
}
