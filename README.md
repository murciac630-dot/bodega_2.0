# FERCO FARMA ERP (`bodega_2.0`)

Aplicación web **React + Vite** conectada directamente al proyecto de producción **Firebase (`bodega-2-6e45e`)** con **Firebase Authentication**, **Cloud Firestore** (colecciones raíz limpias, sin base de datos de prueba) y despliegue automático en **GitHub Pages**.

---

## Cambios principales y optimizaciones

- **Base de datos real sin entorno de pruebas**: se eliminó por completo el espacio de nombres `fercofarma-erp-staging` y las rutas `artifacts/.../public/data/...`. Ahora toda la aplicación opera sobre las colecciones raíz de Firestore en `bodega-2-6e45e`:
  - `staff/{UID}`
  - `config/settings`
  - `products`
  - `clients`
  - `suppliers`
  - `orders`
  - `movements`
- **Configuración oficial de Firebase integrada** en [`src/firebase.js`](src/firebase.js) con caché local persistente multi-pestaña (`persistentLocalCache` + `persistentMultipleTabManager`).
- **Autenticación y control de acceso real (RBAC)**:
  - Inicio de sesión por correo y contraseña con Firebase Authentication y recuperación de contraseña (`sendPasswordResetEmail`).
  - El perfil y rol del operador (`Administrador`, `Despachador` o `Domiciliario`) se leen exclusivamente desde `staff/{UID}` en Firestore y se validan en [`firestore.rules`](firestore.rules).
  - La pantalla inicial de usuario autenticado sin perfil muestra el `UID` con un botón para copiarlo y crear el perfil inicial en Firestore sin errores.
- **Arquitectura modular y carga diferida**:
  - Se dividió el código en componentes reutilizables (`src/components/ui.jsx`) y módulos por vista (`src/views/*.jsx`).
  - `DashboardView` y `LiveMapView` se cargan de forma diferida (`React.lazy`), evitando que roles operativos descarguen librerías pesadas innecesariamente.
  - Se separaron los chunks de React, Firebase, Recharts, Excel (`vendor-xlsx`), mapas (`vendor-leaflet`) e iconos en [`vite.config.js`](vite.config.js).
- **Correcciones operativas y de seguridad**:
  - Al editar un proveedor no se sobrescribe su saldo `saldoCxP`; al editar o importar clientes no se altera su `saldoCxC`.
  - Las tarjetas de entregas muestran claramente el saldo pendiente por cobrar (`saldoPendiente`) en lugar de confundir al domiciliario con pagos previos.
  - En anulación de pedidos (`handleAnularOrder`), todas las lecturas de Firestore se ejecutan antes de cualquier escritura transaccional.
  - Descuentos negativos, costos de domicilio negativos, pagos mixtos inconsistentes y clics dobles quedan bloqueados.
  - La exportación CSV utiliza `Blob` + `URL.createObjectURL` con zona horaria `America/Bogota`, BOM UTF-8 para Excel y protección contra inyección de fórmulas.
  - Se eliminaron referencias rotas (`logo.jpg`, `backdrop-blur-xs`, tipos de evento inexistentes en auditoría) y se agregó un favicon SVG vectorial (`public/favicon.svg`).
  - Los despachos incluyen un campo opcional de **Observaciones** visible para el domiciliario en entregas y exportado en CSV.
- **Nuevas capacidades operativas y logísticas**:
  - **Carga masiva y plantillas Excel/CSV** (`BulkImportModal`): plantillas descargables en `.xlsx` y `.csv` con vista previa y validación por lotes para productos/stock, clientes y proveedores (proveedores solo Administrador; despachadores pueden crear productos nuevos con costo inicial `0`).
  - **Comprobante de compra** (`ReceiptModal`): generación e impresión/PDF (vía iframe oculto) y envío por WhatsApp habilitados únicamente para **Administrador** y **Despachador** desde Despacho POS y Entregas, con datos fiscales, pie configurables, modalidad Delivery App y desglose de saldo a favor.
  - **Orden de ruta y Delivery App** (`DispatchPOSView`, `DeliveriesView`): permite asignar la secuencia de paradas (`Parada #1, #2...`) al despachar o reordenarla después con `↑/↓`, sincronizándola en vivo con el domiciliario; además incluye opción **Delivery App (Externo)** indicando si lo paga el cliente o desde despacho.
  - **Notificaciones PWA bidireccionales** (`public/manifest.webmanifest`, `public/sw.js`, `notifications.js`): alertas sonoras, vibración y notificaciones del navegador cuando se asigna, prioriza o anula un pedido para el `Domiciliario`, y cuando el domiciliario cambia estados, abona excedentes o reporta novedades para el `Despachador` y `Administrador`.
  - **Soporte fotográfico obligatorio en Transferencias** (`paymentProofs`, `PaymentProofModal`): compresión automática en el cliente y regla obligatoria de adjuntar fotografía del comprobante cuando el medio de pago es **Transferencia**.
  - **Confirmación de entrega, bloc de notas, novedades y Saldo a Favor** (`DeliveriesView`, `DispatchPOSView`): el domiciliario confirma si recibió el valor completo o anota novedades/cambios; si paga de más, el excedente queda como **Saldo a Favor** del cliente y se descuenta automáticamente en su próxima compra; si hay novedad de valor o medio, notifica a bodega para ajustar el pedido.
  - **Borrado de despachos anulados**: el `Administrador` puede eliminar registros ya marcados como `Anulado`, conservando íntegros sus contra-asientos en auditoría.
  - **Enlace de ubicación del cliente (`ubicacionUrl`)**: campo `http(s)://` guardado en clientes y editable por pedido con acceso directo a Google Maps o Waze en tarjetas de entregas y maestros.
  - **Mapa en tiempo real de domiciliarios** (`LiveMapView`, `useCourierShiftAndLocation.js`): seguimiento GPS de mínima latencia (cada `1 s` en movimientos y latido cada `2 s`) sobre OpenStreetMap (Leaflet) mientras el turno está activo.
  - **Turnos y liquidación de domiciliarios** (`CourierPayrollView`): cálculo automático por turno (`18:00–23:59` `$50.000 COP`, `00:00–06:00` `$70.000 COP`, configurables en `config/settings`) más todos los domicilios asignados que no hayan sido anulados ni borrados por el Administrador, con descuento automático y obligatorio como `GASTO_OPERATIVO`.
  - **Malla semanal de turnos** (`SchedulesView`): plantilla semanal Excel/CSV de **Miércoles a Domingo** (extensible hasta **Martes** cuando el lunes sea festivo) y editor en línea (`schedules/{weekStart}_{uid}`) visible para `Despachador` y `Domiciliario` en **Mi Horario Semanal**.
  - **Reglas de Firestore** (`firestore.rules`): validación de `ubicacionUrl`, `paymentProofs`, ajustes de pedidos, `saldoAFavor`, orden de ruta, tarifas de turno y permisos por rol para `courierLocations`, `shifts`, `settlements` y `schedules`.

### Matriz de permisos por rol

| Rol | Inventario / Productos | Clientes / CxC | Despachos y Entregas | Finanzas / Proveedores / Usuarios / Auditoría |
| :--- | :--- | :--- | :--- | :--- |
| **Administrador** | Ver, crear, editar costos/precios/stock, archivar y eliminar | Ver, crear, editar, eliminar y cobrar abonos | Ver todo, despachar, organizar rutas, confirmar, ajustar novedades, anular y borrar anulados | Acceso completo |
| **Despachador** | Ver stock y crear productos nuevos (costo inicial `$0`, sin editar precios/costos ni eliminar) | Ver, crear clientes nuevos y registrar abonos a CxC | Despachar, organizar rutas, confirmar Delivery App, resolver novedades y marcar `En Ruta` | Sin acceso |
| **Domiciliario** | Sin acceso | Sin acceso directo (solo abono CxC / saldo a favor atómico al entregar) | Ver solo pedidos asignados en orden de ruta, pasar a `En Ruta`, adjuntar soporte y confirmar entrega/novedades | Sin acceso |

---

## Configuración obligatoria en Firebase Console (`bodega-2-6e45e`)

### 1. Habilitar inicio de sesión por correo y contraseña
1. Abre **Firebase Console → Proyecto `bodega-2-6e45e` → Authentication → Sign-in method**.
2. Habilita **Email/Password** (Correo electrónico/contraseña).
3. Ve a **Authentication → Settings → Authorized domains** y agrega:
   - `murciac630-dot.github.io`

### 2. Crear el primer usuario Administrador
1. En **Authentication → Users → Add user**, crea el usuario administrador (correo y contraseña) y copia su **UID** (también puedes intentar iniciar sesión en la app y copiar el UID desde la tarjeta informativa).
2. En **Firestore Database → Start collection**, crea la colección `staff` con un documento cuyo **Document ID sea exactamente el `UID`** del administrador y estos campos:

```json
{
  "uid": "PEGA_AQUI_EL_UID_DEL_ADMIN",
  "nombre": "Nombre del Administrador",
  "rol": "Administrador",
  "activo": true
}
```

> El campo `uid` y el ID del documento deben coincidir exactamente. Los demás empleados se crean en **Authentication → Users** y se vinculan desde el módulo **Usuarios y Roles** dentro de la app.

### 3. Publicar las reglas de seguridad de Firestore
> **IMPORTANTE:** Publicar `firestore.rules` reemplaza las reglas activas de Firestore del proyecto `bodega-2-6e45e`. Si ya tienes reglas personalizadas en la consola, haz una copia antes de reemplazarlas.

Puedes publicarlas desde **Firestore Database → Rules** copiando el contenido de [`firestore.rules`](firestore.rules), o usando Firebase CLI:

```bash
npm install -g firebase-tools
firebase login
firebase use bodega-2-6e45e
firebase deploy --only firestore:rules,firestore:indexes
```

---

## Despliegue en GitHub Pages

El proyecto ya incluye el flujo [`.github/workflows/pages.yml`](.github/workflows/pages.yml) y `base: './'` en [`vite.config.js`](vite.config.js) para funcionar en cualquier repositorio de GitHub Pages sin cambiar rutas.

1. Sube los archivos del proyecto a la rama `main` de `https://github.com/murciac630-dot/bodega_2.0`.
2. En GitHub, abre **Settings → Pages → Build and deployment → Source** y selecciona **GitHub Actions**.
3. Cada `push` a `main` ejecutará automáticamente:
   - Validación de configuración Firebase (`npm run check:firebase`)
   - Pruebas unitarias (`npm test`)
   - Compilación de producción (`npm run build`)
   - Publicación en `https://murciac630-dot.github.io/bodega_2.0/`

---

## Desarrollo local

```bash
npm install
npm run check:firebase
npm test
npm run dev
```

Compilación y vista previa de producción:

```bash
npm run build
npm run preview
```
