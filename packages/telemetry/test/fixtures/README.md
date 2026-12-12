# Fixtures de ingesta

`traccar-forwarded-position.json` es el sobre de reenvío JSON de Traccar con la
forma que fija `contract.yaml` de E05 (`TraccarForwardedPosition`): `device.uniqueId`
como identidad, `position.fixTime` con desplazamiento UTC, `speed` en nudos y
`course` en grados.

**Hoy es sintético.** Se construyó desde el DTO del contrato porque la
instalación del localizador (E07) todavía no ocurrió y el reenvío no se ha
capturado. La tarea de instalación del plan lo sustituye por la captura real del
primer reenvío **antes de cerrar el build**, verificado contra la
`TRACCAR_VERSION` fijada en el despliegue. Si la versión fijada cambia la forma
del sobre, este archivo y `src/traccar.ts` cambian en el mismo commit.

Los sobres inválidos no viven aquí: se construyen dentro de las pruebas, porque
lo que se prueba es la cuarentena, no un formato real.
