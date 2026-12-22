import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'
import spydaThemes from './src/lib/themes/postcss-themes.js'

export default {
  plugins: [tailwindcss(), spydaThemes(), autoprefixer()],
}
