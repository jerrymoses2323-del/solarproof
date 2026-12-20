'use client'

import React from 'react'
import * as Sentry from '@sentry/nextjs'
import { AlertTriangle } from 'lucide-react'
import { useTranslations } from 'next-intl'

interface Props {
  children: React.ReactNode
  /** Smaller inline fallback for panel-level boundaries */
  inline?: boolean
  label?: string
  /**
   * Optional timeout in milliseconds. When set, the boundary activates its
   * fallback if the children have not mounted within the given time, which
   * lets pages surface a clean error state for stalled async fetches.
   */
  timeoutMs?: number
}

interface State {
  error: Error | null
  timedOut: boolean
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, timedOut: false }

  private timeoutId: ReturnType<typeof setTimeout> | null = null

  static getDerivedStateFromError(error: Error): State {
    return { error, timedOut: false }
  }

  componentDidMount() {
    this.startTimeout()
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.timeoutMs !== this.props.timeoutMs) {
      this.clearTimeout()
      this.startTimeout()
    }
  }

  componentWillUnmount() {
    this.clearTimeout()
  }

  private startTimeout() {
    const { timeoutMs } = this.props
    if (!timeoutMs || timeoutMs <= 0) return
    if (this.state.error || this.state.timedOut) return
    this.timeoutId = setTimeout(() => {
      this.timeoutId = null
      if (this.state.error || this.state.timedOut) return
      const error = new Error(`Timed out after ${timeoutMs}ms`)
      error.name = 'TimeoutError'
      this.setState({ error, timedOut: true })
    }, timeoutMs)
  }

  private clearTimeout() {
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId)
      this.timeoutId = null
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    Sentry.captureException(error, {
      extra: { componentStack: info.componentStack, timedOut: this.state.timedOut },
      tags: { source: 'ErrorBoundary' },
    })
  }

  reset = () => {
    this.clearTimeout()
    this.setState({ error: null, timedOut: false }, () => this.startTimeout())
  }

  private buildIssueUrl(error: Error): string {
    const title = `[Web] ${error.name || 'Error'}: ${error.message || 'Unexpected error'}`.slice(0, 120)
    const body = [
      '### What happened?',
      '',
      '<!-- Describe what you were doing when the error occurred. -->',
      '',
      '### Error message',
      '',
      '```',
      error.message || 'Unknown error',
      '```',
      '',
      '### Stack trace',
      '',
      '```',
      error.stack || 'No stack trace available',
      '```',
      '',
      `_Reported from the web app on ${new Date().toISOString()}_`,
    ].join('\n')

    const params = new URLSearchParams({ title, body, labels: 'bug' })
    return `https://github.com/${process.env.NEXT_PUBLIC_GITHUB_REPO ?? 'owner/repo'}/issues/new?${params.toString()}`
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <ErrorFallback
        inline={this.props.inline}
        label={this.props.label}
        onReset={this.reset}
        issueUrl={this.buildIssueUrl(this.state.error)}
        timedOut={this.state.timedOut}
      />
    )
  }
}

interface FallbackProps {
  inline?: boolean
  label?: string
  onReset: () => void
  issueUrl: string
  timedOut?: boolean
}

function ErrorFallback({ inline, label, onReset, issueUrl, timedOut }: FallbackProps) {
  const t = useTranslations('errors.boundary')
  const description = timedOut ? t('timeoutDescription') : t('description')

  if (inline) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-800 dark:bg-red-950/40"
      >
        <AlertTriangle className="h-6 w-6 text-red-500" aria-hidden="true" />
        <p className="text-sm font-medium text-red-700 dark:text-red-400">
          {label ? t('panelFailedWithLabel', { label }) : t('panelFailed')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            onClick={onReset}
            className="rounded-lg bg-red-100 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 dark:bg-red-900/40 dark:text-red-300 dark:hover:bg-red-900/60"
          >
            {t('retry')}
          </button>
          <a
            href={issueUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-900/40"
          >
            {t('reportIssue')}
          </a>
        </div>
      </div>
    )
  }

  return (
    <div
      role="alert"
      className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-4 text-center"
    >
      <AlertTriangle className="h-12 w-12 text-red-500" aria-hidden="true" />
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
        {label ? t('panelFailedWithLabel', { label }) : t('title')}
      </h2>
      <p className="max-w-md text-gray-500 dark:text-gray-400">{description}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={onReset}
          className="rounded-lg bg-yellow-400 px-5 py-2.5 font-semibold text-gray-900 hover:bg-yellow-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 focus-visible:ring-offset-2"
        >
          {t('tryAgain')}
        </button>
        <a
          href={issueUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-gray-300 px-5 py-2.5 font-semibold text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          {t('reportIssue')}
        </a>
        <button
          onClick={() => window.location.reload()}
          className="rounded-lg border border-gray-300 px-5 py-2.5 font-semibold text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          {t('reloadPage')}
        </button>
      </div>
    </div>
  )
}
