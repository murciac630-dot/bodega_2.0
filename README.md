# FERCO FARMA ERP — entorno de pruebas

Aplicación React + Vite preparada para GitHub Pages y Firebase Authentication / Firestore.

## Qué cambia respecto al TSX adjunto

- Se eliminó por completo la carga de datos demo y los PIN predeterminados.
- Inicio de sesión por correo y contraseña mediante Firebase Authentication.
- El rol se obtiene de `staff/{UID}` en Firestore; no se acepta un rol enviado desde el navegador.
- Se conservaron las rutas de datos existentes: `artifacts/{appId}/public/data/{colección}`.
- El domiciliario consulta y confirma pedidos exclusivamente por `domiciliarioId` (UID de Firebase Authentication); no puede listar ni leer directamente la colección de clientes.
- El despachador puede consultar el directorio de personal necesario para asignar domiciliarios.
- Finanzas, proveedores, movimientos y gestión de usuarios quedan limitados al administrador.
- El libro `movements` no permite actualizaciones ni eliminaciones desde el cliente.
- El administrador puede crear y editar productos, clientes y proveedores; puede archivar/reactivar productos y eliminar definitivamente maestros solo cuando no tengan saldo, stock ni referencias históricas (los productos con pedidos o movimientos se archivan para conservar la trazabilidad). El despachador puede crear clientes, pero no editar/eliminar maestros ni cambiar inventario.
- Los ajustes manuales de stock y altas con stock inicial generan un movimiento de auditoría.
- Las ventas y entregas se escriben mediante transacciones para reducir problemas por operaciones simultáneas y evitar cobrar / entregar dos veces. El recaudo de efectivo en ruta distingue lo recibido por el domiciliario de lo ya pagado en bodega; la cartera y el tipo de pago se actualizan de forma atómica.
- Cada pedido conserva la referencia del movimiento de venta y del cierre de entrega; al anular, los contra-asientos se generan por movimiento de pago para conservar el medio de pago original. Si falta un movimiento o los totales no cuadran, la anulación se bloquea y solicita conciliación.
- Se validan cupos de crédito, montos de abonos y cruces, valores de inventario y fechas inválidas.
- Los consecutivos son identificadores únicos con marca de tiempo y sufijo aleatorio de mayor entropía; dejan de depender de `list.length`, que podía producir duplicados entre dispositivos.

## Configuración Firebase web mediante GitHub Actions

El proyecto está preparado para leer la configuración desde GitHub Actions `Variables` (preferidas) o `Secrets` (alternativa). El workflow valida el proyecto `bodega-2-6e45e` y exige el namespace `fercofarma-erp-staging` antes de compilar. No se guarda la configuración del cliente dentro del ZIP.

En GitHub → Settings → Secrets and variables → Actions, crea estas variables con los valores de Firebase Console: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` y `VITE_FIRESTORE_APP_ID=fercofarma-erp-staging`. Si ya las configuraste con esos nombres, no necesitas repetir este paso.

Los valores Firebase Web config son configuración de cliente y quedan visibles en el bundle del navegador; no son credenciales de administrador. La seguridad real depende de Firebase Authentication y, especialmente, de las reglas de Firestore. No coloques en el frontend claves privadas, service-account JSON ni credenciales de Firebase Admin. Para desarrollo local, copia `.env.example` como `.env.local` y completa los valores.

## Configuración de Firebase Authentication

1. Firebase Console → Authentication → Sign-in method → habilita **Email/Password**.
2. Authentication → Settings → Authorized domains → agrega `murciac630-dot.github.io`.
3. Crea primero la cuenta del administrador en Authentication → Users → Add user.
4. Copia el UID que Firebase asignó a esa cuenta.
5. Firestore → crea este documento en el namespace aislado de pruebas:

`artifacts/fercofarma-erp-staging/public/data/staff/{UID_DEL_ADMIN}`

Con los campos:

```json
{
  "uid": "UID_DEL_ADMIN",
  "nombre": "Nombre del administrador",
  "rol": "Administrador",
  "activo": true
}
```

El UID debe ser tanto el ID del documento como el valor del campo `uid`. No se utiliza PIN. Después de iniciar sesión como administrador, crea las cuentas de los demás empleados en Authentication → Users y vincula cada UID en Usuarios y Roles dentro de la aplicación.

## Firestore: rutas y reglas

El TSX original construía referencias bajo `artifacts/{appId}/public/data`. La versión de pruebas conserva esa estructura, pero utiliza por defecto `fercofarma-erp-staging`, aislado del espacio original `fercofarma-erp-default`. El ID del proyecto Firebase (`bodega-2-6e45e`) no es el mismo que el namespace (`appId`).

Las reglas entregadas están en `firestore.rules` y solo autorizan el namespace `fercofarma-erp-staging`. **ATENCIÓN:** publicar `firestore.rules` reemplaza las reglas actuales de toda la base Firestore. Como no pude leer las reglas actuales de tu consola, no ejecutes el despliegue directo sin exportar/copiar primero tus reglas y fusionar estas reglas de staging con ellas. Esto evita bloquear otras aplicaciones o rutas que compartan el proyecto. En Firestore las concesiones de bloques `match` aplicables se combinan como OR: si ya existe una regla comodín que concede lectura/escritura, añadir estas reglas no la anula. Revisa y elimina/ajusta cualquier regla amplia que también alcance el namespace de staging. Si el proyecto se usa exclusivamente para esta app, puedes reemplazar las reglas solo después de comprobarlo. El paquete no las publica automáticamente. Comandos:

```bash
npm install -g firebase-tools
firebase login
firebase use bodega-2-6e45e
firebase deploy --only firestore:rules
```

También puedes copiarlas en Firestore → Rules y publicar desde la consola. **Haz una copia de seguridad / exportación antes de cambiar las reglas** y prueba primero con el administrador inicial ya creado. Las reglas son intencionalmente restrictivas: el domiciliario solo consulta pedidos asignados, el despacho puede modificar únicamente las existencias y saldos necesarios, y el ledger financiero es de solo creación desde la aplicación.

## Usuarios existentes y compatibilidad

Los registros antiguos de `staff` que tengan IDs como `staff-admin` y solo PIN no sirven como identidad de Authentication. Crea perfiles nuevos `staff/{UID}` con campo `uid` igual al ID. Las órdenes deben almacenar `domiciliarioId` igual al UID del domiciliario. No se utiliza el nombre como alternativa de autorización. Como el namespace de staging es nuevo, los pedidos de prueba deben crearse con esta asignación desde el inicio.

Los pedidos nuevos guardan `domiciliarioId`. En este entorno aislado no hay compatibilidad de autorización por nombre: los pedidos deben asignarse a un UID real de Firebase Authentication.

## Despliegue en GitHub Pages

Si aún no has clonado el repositorio, abre PowerShell y ejecuta:

```powershell
git clone https://github.com/murciac630-dot/ferco-farma-wms.git
cd ferco-farma-wms
git fetch origin
git switch staging/firebase-auth-github-pages
```

Extrae el ZIP descargable y copia el contenido de la carpeta `ferco-farma-staging` en la raíz del repositorio clonado. El workflow ejecuta directamente desde esa raíz: instala dependencias, valida Firebase, ejecuta pruebas y compila. Luego:

```powershell
git add .
git commit -m "Prepare FERCO FARMA ERP staging"
git push -u origin staging/firebase-auth-github-pages
```

El workflow `.github/workflows/pages.yml` compila, ejecuta pruebas y publica cuando hay push a la rama `staging/firebase-auth-github-pages`.

1. Repositorio → Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. En Firebase Authentication → Settings → Authorized domains, agrega `murciac630-dot.github.io`.
3. Revisa el resultado del workflow en Actions. Solo cuando termine correctamente, la URL esperada será `https://murciac630-dot.github.io/ferco-farma-wms/`.

El `base` de Vite ya está configurado para ese nombre de repositorio. Si renombras el repo, actualiza `vite.config.js`. La página lleva `noindex`, pero GitHub Pages sigue siendo un sitio público: no uses datos personales ni transacciones reales durante esta prueba. El componente importa el `logo.jpg` que ya está versionado en la raíz del repositorio, de modo que Vite lo incluya en el bundle.

## Desarrollo local

En PowerShell (Windows):

```powershell
Copy-Item .env.example .env.local
# Completa los valores VITE_FIREBASE_* en .env.local
npm install
npm run dev
```

En macOS / Linux:

```bash
cp .env.example .env.local
# Completa los valores VITE_FIREBASE_* en .env.local
npm install
npm run dev
```

Pruebas y build:

```bash
npm test
npm run build
npm run preview
```


## Guion de pruebas de aceptación del equipo

Antes de iniciar, registra el nombre de la persona, rol, dispositivo/navegador y hora de cada prueba. Usa solo datos inventados dentro del namespace `fercofarma-erp-staging`.

### Administrador

- Inicia sesión y verifica Dashboard, Caja, Auditoría, Usuarios, Configuración, Inventario, Clientes y Proveedores.
- Crea un producto con stock inicial; verifica que aparezca el movimiento `INVENTARIO_ALTA`.
- Edita precio, costo y stock; verifica el movimiento `AJUSTE_INVENTARIO` para variaciones de existencias.
- Intenta eliminar el producto con stock mayor que cero (debe bloquearlo); lleva el stock a cero y vuelve a intentar (debe eliminar y auditar).
- Crea/edita/elimina un cliente sin cartera y un proveedor sin deuda. La eliminación con saldo distinto de cero debe bloquearse.
- Crea pedidos, anula uno y verifica devolución de existencias, cartera y contra-asiento.
- Desactiva otro perfil staff y comprueba que pierde acceso después de actualizar la sesión.

### Despachador

- Verifica que no vea Caja, Auditoría, Configuración, Usuarios ni Proveedores, y que los costos de compra no se muestren.
- Crea un cliente; registra ventas de contado, crédito y mixtas.
- Comprueba descuento de tarifa, descuento extraordinario con motivo obligatorio, cupo de crédito y stock insuficiente.
- Asigna un domiciliario y valida que el pedido aparezca en Entregas.
- Registra un abono de cliente y confirma que CxC y movimientos se actualicen correctamente.

### Domiciliario

- Verifica que solo vea pedidos asignados a su UID; un pedido asignado solo por nombre no debe ser visible.
- Cambia un pedido de Pendiente a En Ruta y después confirma entrega con efectivo, transferencia o crédito.
- Comprueba que el saldo pendiente y la CxC disminuyan una sola vez; vuelve a intentar confirmar el pedido (debe impedir el doble cierre).
- Comprueba que no tenga acceso a productos, listas de clientes, proveedores, caja, usuarios ni auditoría.

### Pruebas de concurrencia / regresión

- Dos despachadores intentan vender simultáneamente la última unidad: solo una operación debe completarse.
- Dos sesiones intentan confirmar la misma entrega: el segundo intento debe rechazarse sin duplicar el recaudo.
- Se intenta registrar un abono mayor al saldo, un cruce mayor a cualquiera de las cuentas y una compra con cantidad cero o decimal: todos deben rechazarse.
- Exporta CSV y comprueba que acentos, comillas y nombres con caracteres especiales se abran correctamente en Excel.
- Haz una venta mixta (efectivo + transferencia), confirma entrega y luego anúlala como administrador: deben aparecer contra-asientos separados por medio de pago y los KPIs de efectivo/transferencia deben volver a su valor anterior.

## Limitaciones que deben resolverse antes de operar en producción

- El navegador no puede crear / deshabilitar usuarios de Authentication de forma privilegiada. En esta versión el alta de cuenta se hace en Firebase Console y el administrador vincula el UID en la app. Automatizar creación de usuarios requiere una Cloud Function protegida o backend con Firebase Admin SDK.
- El reparto de costo de los abonos genéricos a CxC todavía usa el supuesto original del 70% (`CreditsAndCrossingsView`). Debe definirse una regla contable real por factura antes de tomar esos reportes como contabilidad definitiva.
- Las compras a proveedor, abonos y cruces deben someterse a una ronda adicional de pruebas de concurrencia y reconciliación antes de producción.
- Los consecutivos ahora son únicos, pero no numéricos correlativos. Para correlativos estrictos se requiere un contador de Firestore transaccional dedicado.
- GitHub Pages es alojamiento estático público: nunca almacenes contraseñas, claves privadas de cuentas de servicio ni secretos administrativos en el frontend.
- Se incorporó el objeto de configuración web compartido en esta conversación. No se verificó el contenido actual de Firestore ni sus reglas activas desde la consola. No se borraron ni modificaron documentos de Firestore.
