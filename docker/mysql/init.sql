-- Roda uma vez, na criação do contêiner. Cria o banco auxiliar que o "prisma migrate
-- dev" usa para comparar migrations e libera os bancos que os testes criam sozinhos.
CREATE DATABASE IF NOT EXISTS `vigiasite_shadow`;
GRANT ALL PRIVILEGES ON `vigiasite%`.* TO 'vigiasite'@'%';
