import { bootstrapApplication } from '@angular/platform-browser'
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http'
import { provideRouter } from '@angular/router'

import { AppComponent } from './app/app.component'
import { appRoutes } from './app/app.routes'
import { authInterceptor } from './app/core/interceptors/auth.interceptor'

bootstrapApplication(AppComponent, {
  providers: [
    provideRouter(appRoutes),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor]))
  ]
}).catch((error) => {
  console.error(error)
})
