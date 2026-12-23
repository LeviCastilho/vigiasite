-- Roda uma vez, na criação do contêiner. Cria os bancos dos testes e o banco
-- auxiliar que o "prisma migrate dev" usa para comparar migrations.
CREATE DATABASE IF NOT EXISTS `vigiasite_test_api`;
CREATE DATABASE IF NOT EXISTS `vigiasite_test_worker`;
CREATE DATABASE IF NOT EXISTS `vigiasite_shadow`;
GRANT ALL PRIVILEGES ON `vigiasite%`.* TO 'vigiasite'@'%';
