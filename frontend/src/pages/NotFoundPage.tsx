import { Link } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader } from '../components/ui/Card'

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-white">Page not found</div>
          <div className="text-sm text-white/55">The page you’re looking for doesn’t exist.</div>
        </CardHeader>
        <CardContent className="pt-4">
          <Link to="/">
            <Button type="button">Back to dashboard</Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}

