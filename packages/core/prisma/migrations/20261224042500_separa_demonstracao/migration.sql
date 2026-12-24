-- Demonstração e uso real passam a conviver no mesmo banco, cada cliente de um lado.
ALTER TABLE `clients` ADD COLUMN `is_demo` BOOLEAN NOT NULL DEFAULT false;

-- O nome só precisa ser único dentro de cada lado.
CREATE UNIQUE INDEX `clients_is_demo_name_key` ON `clients`(`is_demo`, `name`);
DROP INDEX `clients_name_key` ON `clients`;

-- Banco sem administrador de verdade era só demonstração: tudo o que está nele é dela.
UPDATE `clients` SET `is_demo` = true
WHERE NOT EXISTS (SELECT 1 FROM `users` WHERE `role` = 'ADMIN' AND `is_demo` = false);

-- Menos os três sites reais que ela mostrava. Eles saem com o histórico já medido.
INSERT INTO `clients` (`name`, `is_demo`, `updated_at`)
SELECT DISTINCT 'Projetos próprios', false, UTC_TIMESTAMP(3)
FROM `sites` JOIN `clients` ON `clients`.`id` = `sites`.`client_id`
WHERE `clients`.`is_demo` = true AND `sites`.`slug` IN ('castilloexp', 'prova-pronta', 'vagascout');

UPDATE `sites`
JOIN `clients` AS `demo` ON `demo`.`id` = `sites`.`client_id` AND `demo`.`is_demo` = true
JOIN `clients` AS `own` ON `own`.`name` = 'Projetos próprios' AND `own`.`is_demo` = false
SET `sites`.`client_id` = `own`.`id`
WHERE `sites`.`slug` IN ('castilloexp', 'prova-pronta', 'vagascout');

-- A data destas contas marca a última limpeza. Com ela no passado, a demonstração é
-- remontada com os sites novos assim que a aplicação ligar.
UPDATE `users` SET `created_at` = '2000-01-01 00:00:00.000'
WHERE `is_demo` = true AND EXISTS (SELECT 1 FROM `clients` WHERE `clients`.`is_demo` = true);
