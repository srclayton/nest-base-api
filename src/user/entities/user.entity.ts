import {
  Column,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { OneTimePassword } from './one-time-password.entity';

@Entity()
export class User {
  constructor(
    username: string,
    name: string,
    password: string,
    email: string,
    role: string,
  ) {
    this.username = username;
    this.name = name;
    this.password = password;
    this.email = email;
    this.role = role;
  }
  @PrimaryGeneratedColumn('uuid')
  @Unique(['id'])
  readonly id: string;
  //-------------------------------------------------------------------

  @Column({ unique: true, type: 'varchar', length: 50, nullable: false })
  readonly username: string;

  //-------------------------------------------------------------------
  @Column({ unique: true, type: 'varchar', length: 50, nullable: false })
  readonly email: string;
  //-------------------------------------------------------------------

  @Column({ type: 'varchar', length: 100, nullable: false })
  readonly name: string;
  //-------------------------------------------------------------------

  @Column({ type: 'varchar', length: 60, nullable: false })
  readonly password: string;
  //-------------------------------------------------------------------

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  readonly createdAt: Date;
  //-------------------------------------------------------------------

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  readonly updatedAt: Date;
  //-------------------------------------------------------------------

  @Column({ type: 'timestamp', nullable: true })
  readonly deletedAt: Date;
  //-------------------------------------------------------------------

  @Column({ type: 'boolean', default: true, nullable: false })
  readonly isActive: boolean;
  //-------------------------------------------------------------------

  @Column({ type: 'timestamp', nullable: true })
  readonly lastLoginAt: Date;

  @Column({
    type: 'enum',
    enum: ['user', 'admin'],
    nullable: false,
    default: 'user',
  })
  readonly role: string;

  //-------------------------------------------------------------------
  @OneToMany(() => OneTimePassword, (tempPassword) => tempPassword.user)
  temporaryPassword: OneTimePassword[];
}
